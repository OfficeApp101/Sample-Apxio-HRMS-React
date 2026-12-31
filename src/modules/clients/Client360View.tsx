import React, { useMemo, useState } from 'react';
import {
  Upload,
  Layers,
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Edit3,
  HeartPulse,
  LayoutGrid,
  Mail,
  MapPin,
  Plus,
  LogOut,
  RotateCcw,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  ClientAccount,
  ClientInsurance,
  ClientLeavePolicy,
  IndianState,
  ServiceFeeType,
} from '../../types/hrms.types';
import { STATES, STATE_GST_CODES, getTodayIso } from '../../config/statutory.config';
import { addMonths, compactInr, downloadFile, getInsuranceSummary, inr } from '../../engine/formatters';
import { validateGstin, validatePan } from '../../engine/validators.engine';
import {
  ATTENDANCE_CYCLE_PRESETS,
  formatAttendanceCycleLabel,
  normalizeAttendanceStartDay,
} from '../../engine/attendanceAndLeave.engine';
import { getNextClientCode, getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { useMasterRules } from '../../services/masterRules.store';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { KpiCard } from '../../components/ui/KpiCard';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { Modal } from '../../components/ui/Modal';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { CLIENT_BULK_SCHEMA } from '../../engine/flexibleCsv.engine';
import { downloadExcelWorkbook } from '../../engine/excelWorkbook.engine';
import { canDeleteRecord } from '../../config/rbac.config';
import { ParentRollupAndRateCardsModal } from './ParentRollupAndRateCardsModal';
import { DatePicker } from '../../components/ui/DatePicker';
import { NumberInput } from '../../components/ui/NumberInput';
import { useClientHolidays } from '../../services/holidayCalendar.store';
import { ClientHolidayCalendarPanel } from '../portals/ClientHolidayCalendarPanel';
import {
  LWW_MONTHLY_PROVISION_PRESETS,
  createDefaultLwwPolicy,
  getLwwPolicyWarnings,
  validateLwwPolicy,
} from '../../engine/lwwEngine';

type ClientSortKey = 'billing' | 'headcount' | 'burn' | 'name';

const GMC_AMOUNT_PRESETS = [
  '₹1 Lakh',
  '₹2 Lakh',
  '₹3 Lakh',
  '₹5 Lakh',
  '₹7.5 Lakh',
  '₹10 Lakh',
] as const;

const formatGmcLabel = (
  coverageType: 'Self Only' | 'Family Floater',
  amount: string
): string => {
  const cleanAmt = amount.trim() || '₹3 Lakh';
  return `${cleanAmt} — ${coverageType}`;
};

/** Backwards-compatible parser for legacy free-text GMC labels like '₹3L Floater' or '₹5L Family' */
const normalizeInsuranceForForm = (ins: ClientInsurance): ClientInsurance => {
  const rawLabel = (ins.gmcSumInsured ?? '').trim();
  const inferredType: 'Self Only' | 'Family Floater' =
    ins.gmcCoverageType ??
    (/self/i.test(rawLabel) ? 'Self Only' : 'Family Floater');

  let inferredAmt = ins.gmcSumInsuredAmount?.trim() ?? '';
  if (!inferredAmt) {
    const matchLakh = /₹?\s*(\d+(?:\.\d+)?)\s*(?:l|lakh|lakhs)/i.exec(rawLabel);
    if (matchLakh) {
      inferredAmt = `₹${matchLakh[1]} Lakh`;
    } else if (rawLabel) {
      inferredAmt = rawLabel.replace(/\s*[-—]\s*(family floater|self only)$/i, '').trim() || '₹3 Lakh';
    } else {
      inferredAmt = '₹3 Lakh';
    }
  }

  return {
    ...ins,
    gmcCoverageType: inferredType,
    gmcSumInsuredAmount: inferredAmt,
    gmcSumInsured: formatGmcLabel(inferredType, inferredAmt),
  };
};

const createEmptyClientForm = (): Omit<ClientAccount, 'id'> => {
  const today = getTodayIso();
  return {
    name: '',
    industry: '',
    gstin: '',
    panNumber: '',
    state: 'Maharashtra',
    onboardingDate: today,
    attendanceCycleStartDay: 1,
    billingModel: 'Centralized HQ',
    paymentTermsDays: 30,
    tdsSection: '194C',
    tdsRate: 2,
    replacementGuaranteeDays: 60,
    serviceFeeType: '% Markup on CTC',
    markupPercent: 10,
    serviceFeeFixed: 0,
    transferMarkupPercent: 5,
    transferServiceFeeFixed: 0,
    onboardingFee: 3_500,
    transferSetupFee: 0,
    reimbursementServiceFeePercent: 0,
    contactName: '',
    contactEmail: '',
    workLocations: [
      {
        id: `loc-${Date.now()}`,
        label: 'Head Office',
        address: '',
        city: '',
        state: 'Maharashtra',
        pincode: '',
        isSezLut: false,
        pos: [
          {
            id: `po-${Date.now()}`,
            poType: 'PO',
            poNumber: '',
            poExpiryDate: addMonths(today, 12),
            poBudget: 15_00_000,
            poUtilized: 0,
          },
        ],
      },
    ],
    insurance: {
      gmcEnabled: true,
      gmcCoverageType: 'Family Floater',
      gmcSumInsuredAmount: '₹3 Lakh',
      gmcSumInsured: '₹3 Lakh — Family Floater',
      gmcPremium: 650,
      gpaEnabled: true,
      gpaPremium: 180,
      wcEnabled: false,
      wcPremium: 0,
      gtlEnabled: false,
      gtlPremium: 0,
    },
    leavePolicy: {
      mode: 'State S&E Act',
      casualLeaves: 8,
      sickLeaves: 7,
      earnedLeaves: 15,
      encashmentMode: 'EXIT_ONLY',
      lwwPolicy: createDefaultLwwPolicy('OSH_CODE', 'ADULT'),
    },
  };
};

interface ClientDerivedMetrics {
  total: number;
  sourcing: number;
  transfer: number;
  billing: number;
  margin: number;
  marginPct: number;
  totalPos: number;
  peakBurnPct: number;
  burnAlertCount: number;
}

export const Client360View: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeCycle, clients, setClients, associates, setAssociates, claims, fnfs, invoices, payrollRows, agencyOffices, getClientBillingOffice, activeUser, logAudit, toast } =
    useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const { rules: masterRules } = useMasterRules();
  const masterIndustries = useMemo(() => {
    const v = masterRules.customVariables.find(
      (x) => x.key.toUpperCase() === 'CLIENT_INDUSTRIES' && typeof x.value === 'string' && x.value.trim()
    );
    return v ? String(v.value).split(',').map((s) => s.trim()).filter(Boolean) : [];
  }, [masterRules.customVariables]);

  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'ALL' | IndianState>('ALL');
  const [burnAlertOnly, setBurnAlertOnly] = useState(false);
  const [sortBy, setSortBy] = useState<ClientSortKey>('billing');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [collapsedLocations, setCollapsedLocations] = useState<Record<string, boolean>>({});

  const [modal, setModal] = useState<{
    open: boolean;
    editId: string | null;
    tab: 'basic' | 'locations' | 'insurance' | 'holidays';
  }>({ open: false, editId: null, tab: 'basic' });
  const [form, setForm] = useState<Omit<ClientAccount, 'id'>>(() => createEmptyClientForm());
  const [customGmcMode, setCustomGmcMode] = useState(false);
  const [customCutoffMode, setCustomCutoffMode] = useState<boolean>(false);
  const [customCutoffText, setCustomCutoffText] = useState<string>('25');
  const [rollupModalTab, setRollupModalTab] = useState<'rollup' | 'ratecards' | null>(null);
  const { holidaysForClient } = useClientHolidays();
  const [deleteClientTarget, setDeleteClientTarget] = useState<ClientAccount | null>(null);
  const [selClientIds, setSelClientIds] = useState<string[]>([]);
  const [bulkClientOpen, setBulkClientOpen] = useState(false);

  const handleBulkDeleteClients = (): void => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete client accounts.', 'warning');
      return;
    }
    if (selClientIds.length === 0) return;
    const deletable = clients.filter(
      (c) => selClientIds.includes(c.id) && !associates.some((a) => a.clientId === c.id)
    );
    const blockedCount = selClientIds.length - deletable.length;
    if (deletable.length === 0) {
      toast(
        'Cannot Delete Mapped Clients',
        'All selected clients have active/historical associates mapped. Redeploy or remove associates first.',
        'warning'
      );
      return;
    }
    const delSet = new Set(deletable.map((c) => c.id));
    setClients((prev) => prev.filter((c) => !delSet.has(c.id)));
    logAudit(
      activeUser.fullName,
      `Bulk deleted ${deletable.length} client(s): ${deletable.map((c) => c.name).join(', ')}`
    );
    toast(
      'Clients Deleted',
      blockedCount > 0
        ? `Removed ${deletable.length} unmapped client(s); skipped ${blockedCount} client(s) with mapped associates.`
        : `Removed ${deletable.length} client account(s).`,
      'warning'
    );
    setSelClientIds([]);
  };
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Notice Period' | 'Exited'>('ALL');
  const [exitClientModal, setExitClientModal] = useState<{
    client: ClientAccount;
    status: 'Notice Period' | 'Exited';
    exitDate: string;
    exitReason: string;
  } | null>(null);

  const clientMetricsMap = useMemo(() => {
    const map = new Map<string, ClientDerivedMetrics>();
    clients.forEach((cli) => {
      const cliAscs = associates.filter(
        (a) => a.clientId === cli.id && a.status !== 'Pre-Joining'
      );
      const ascIds = new Set(cliAscs.map((a) => a.id));
      const rows = payrollRows.filter((r) => ascIds.has(r.associateId));
      const billing = rows.reduce((s, r) => s + r.billAmount, 0);
      const margin = rows.reduce((s, r) => s + r.grossMarginAmount, 0);
      const sourcing = cliAscs.filter((a) => a.engagementType !== 'Transfer').length;

      let totalPos = 0;
      let peakBurnPct = 0;
      let burnAlertCount = 0;
      cli.workLocations.forEach((loc) => {
        totalPos += loc.pos.length;
        loc.pos.forEach((po) => {
          const pct =
            po.poBudget > 0 ? Math.min(100, Math.round((po.poUtilized / po.poBudget) * 100)) : 0;
          if (pct > peakBurnPct) peakBurnPct = pct;
          if (pct >= 80) burnAlertCount += 1;
        });
      });

      map.set(cli.id, {
        total: cliAscs.length,
        sourcing,
        transfer: cliAscs.length - sourcing,
        billing,
        margin,
        marginPct: billing > 0 ? Number(((margin / billing) * 100).toFixed(1)) : 0,
        totalPos,
        peakBurnPct,
        burnAlertCount,
      });
    });
    return map;
  }, [clients, associates, payrollRows]);

  const portfolioStats = useMemo(() => {
    let totalBilling = 0;
    let totalPos = 0;
    let burnAlerts = 0;
    let totalSites = 0;
    clients.forEach((cli) => {
      totalSites += cli.workLocations.length;
      const m = clientMetricsMap.get(cli.id);
      if (m) {
        totalBilling += m.billing;
        totalPos += m.totalPos;
        burnAlerts += m.burnAlertCount;
      }
    });
    const confirmedHeadcount = associates.filter((a) => a.status !== 'Pre-Joining').length;
    return { totalBilling, totalPos, burnAlerts, totalSites, confirmedHeadcount };
  }, [clients, associates, clientMetricsMap]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients
      .filter((cli) => {
        if (stateFilter !== 'ALL' && cli.state !== stateFilter) return false;
        const effStatus = cli.status ?? 'Active';
        if (statusFilter !== 'ALL' && effStatus !== statusFilter) return false;
        const m = clientMetricsMap.get(cli.id);
        if (burnAlertOnly && (m?.burnAlertCount ?? 0) === 0) return false;
        if (!q) return true;
        return `${cli.clientCode ?? ''} ${cli.name} ${cli.industry} ${cli.gstin} ${cli.panNumber} ${cli.contactName} ${cli.contactEmail} ${cli.state}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const ma = clientMetricsMap.get(a.id);
        const mb = clientMetricsMap.get(b.id);
        if (sortBy === 'billing') return (mb?.billing ?? 0) - (ma?.billing ?? 0);
        if (sortBy === 'headcount') return (mb?.total ?? 0) - (ma?.total ?? 0);
        if (sortBy === 'burn') return (mb?.peakBurnPct ?? 0) - (ma?.peakBurnPct ?? 0);
        return a.name.localeCompare(b.name);
      });
  }, [clients, stateFilter, statusFilter, burnAlertOnly, search, sortBy, clientMetricsMap]);

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedClients = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredClients.slice(start, start + pageSize);
  }, [filteredClients, safePage, pageSize]);

  const gstinCheck = useMemo(
    () => validateGstin(form.gstin, form.state, form.panNumber),
    [form.gstin, form.state, form.panNumber]
  );
  const panCheck = useMemo(() => validatePan(form.panNumber, 'corporate'), [form.panNumber]);

  const sameGstinClient = useMemo(() => {
    const clean = form.gstin.trim().toUpperCase();
    if (clean.length < 15) return null;
    return clients.find((c) => c.id !== modal.editId && c.gstin.toUpperCase() === clean) ?? null;
  }, [clients, form.gstin, modal.editId]);

  const samePanCount = useMemo(() => {
    const clean = form.panNumber.trim().toUpperCase();
    if (clean.length < 10) return 0;
    return clients.filter((c) => c.id !== modal.editId && c.panNumber.toUpperCase() === clean).length;
  }, [clients, form.panNumber, modal.editId]);

  const handleGstinChange = (rawVal: string): void => {
    const cleaned = rawVal.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 15);
    const check = validateGstin(cleaned);
    setForm((prev) => {
      const next: Omit<ClientAccount, 'id'> = { ...prev, gstin: cleaned };
      if (check.valid && check.derivedPan && check.derivedState) {
        next.panNumber = check.derivedPan;
        next.state = check.derivedState;
      }
      return next;
    });
  };

  const toggleRowExpand = (clientId: string): void => {
    setExpandedRows((prev) => ({ ...prev, [clientId]: !prev[clientId] }));
  };

  const openEditModal = (cli: ClientAccount, initialTab: 'basic' | 'locations' | 'insurance' | 'holidays' = 'basic'): void => {
    const normIns = normalizeInsuranceForForm(cli.insurance);
    const isPresetAmt = GMC_AMOUNT_PRESETS.includes(
      (normIns.gmcSumInsuredAmount ?? '') as (typeof GMC_AMOUNT_PRESETS)[number]
    );
    setCustomGmcMode(!isPresetAmt);
    setForm({
      ...cli,
      attendanceCycleStartDay: normalizeAttendanceStartDay(cli.attendanceCycleStartDay),
      billingModel: cli.billingModel ?? 'Centralized HQ',
      transferSetupFee: cli.transferSetupFee ?? 0,
      reimbursementServiceFeePercent: cli.reimbursementServiceFeePercent ?? 0,
      workLocations: cli.workLocations.map((l) => ({
        ...l,
        isSezLut: Boolean(l.isSezLut),
        billingGstin: l.billingGstin ?? '',
        billingState: l.billingState,
        pos: l.pos.map((p) => ({ ...p })),
      })),
      insurance: normIns,
      leavePolicy: { ...cli.leavePolicy },
    });
    const initStartDay = normalizeAttendanceStartDay(cli.attendanceCycleStartDay);
    const isCustomInit = !ATTENDANCE_CYCLE_PRESETS.some((p) => p.startDay === initStartDay);
    setCustomCutoffMode(isCustomInit);
    setCustomCutoffText(String(initStartDay));
    setModal({ open: true, editId: cli.id, tab: initialTab });
  };

  const openNewModal = (): void => {
    setCustomGmcMode(false);
    setCustomCutoffMode(false);
    setCustomCutoffText('25');
    setForm(createEmptyClientForm());
    setModal({ open: true, editId: null, tab: 'basic' });
  };

  const exportClientsCsv = (): void => {
    if (filteredClients.length === 0) {
      toast('No Clients to Export', 'Onboard at least one client first.', 'warning');
      return;
    }
    const esc = (v: string | number | undefined): string =>
      `"${String(v ?? '').replace(/"/g, '""')}"`;

    const header = [
      'ClientCode',
      'ClientName',
      'Industry',
      'GSTIN',
      'PAN',
      'BillingState',
      'OnboardingDate',
      'PaymentTermsDays',
      'TDSSection',
      'TDSRatePct',
      'ServiceFeeModel',
      'SourcingRate',
      'TransferRate',
      'SourcingOnboardingFeeINR',
      'TransferSetupFeeINR',
      'GMCCoverage',
      'InsuranceMonthlyINR',
      'SitesCount',
      'HasSezLutSite',
      'POsCount',
      'PeakPOBurnPct',
      'DeployedHeadcount',
      'CycleBillingINR',
      'GrossMarginPct',
      'SPOCName',
      'SPOCEmail',
    ].join(',');

    const rows = filteredClients.map((cli) => {
      const m = clientMetricsMap.get(cli.id);
      const ins = getInsuranceSummary(cli.insurance);
      const isFixed = cli.serviceFeeType === 'Fixed Fee / Associate';
      const hasSez = cli.workLocations.some((l) => l.isSezLut);
      return [
        esc(cli.clientCode ?? ''),
        esc(cli.name),
        esc(cli.industry),
        esc(cli.gstin),
        esc(cli.panNumber),
        esc(cli.state),
        esc(cli.onboardingDate || ''),
        cli.paymentTermsDays,
        esc(cli.tdsSection),
        cli.tdsRate,
        esc(cli.serviceFeeType),
        isFixed ? cli.serviceFeeFixed : `${cli.markupPercent}%`,
        isFixed ? cli.transferServiceFeeFixed : `${cli.transferMarkupPercent}%`,
        cli.onboardingFee,
        cli.transferSetupFee ?? 0,
        esc(cli.insurance.gmcEnabled ? cli.insurance.gmcSumInsured : 'Disabled'),
        ins.total,
        cli.workLocations.length,
        hasSez ? 'Yes' : 'No',
        m?.totalPos ?? 0,
        m?.peakBurnPct ?? 0,
        m?.total ?? 0,
        m?.billing ?? 0,
        m?.marginPct ?? 0,
        esc(cli.contactName),
        esc(cli.contactEmail),
      ].join(',');
    });

    downloadFile(
      `Apxio_Client_Master_${getTodayIso()}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
    logAudit(activeUser.fullName, `Exported Client Master CSV (${filteredClients.length} client(s))`);
    toast('Client Master Exported', `Downloaded ${filteredClients.length} client account(s).`);
  };

  const saveClient = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!form.name.trim()) {
      setModal((m) => ({ ...m, tab: 'basic' }));
      toast('Missing Client Name', 'Client Legal Name is required.', 'warning');
      return;
    }

    const gCheck = validateGstin(form.gstin, form.state, form.panNumber);
    if (!gCheck.valid) {
      setModal((m) => ({ ...m, tab: 'basic' }));
      toast('Invalid GSTIN', gCheck.error ?? 'Enter a valid 15-character Indian GSTIN.', 'warning');
      return;
    }

    const pCheck = validatePan(form.panNumber, 'corporate');
    if (!pCheck.valid) {
      setModal((m) => ({ ...m, tab: 'basic' }));
      toast('Invalid Corporate PAN', pCheck.error ?? 'Enter a valid 10-character PAN.', 'warning');
      return;
    }

    if (
      form.workLocations.some(
        (l) => !l.label.trim() || !l.address.trim() || !l.city.trim() || !l.pincode.trim()
      )
    ) {
      setModal((m) => ({ ...m, tab: 'locations' }));
      toast(
        'Incomplete Location Address',
        'Site Label, Street Address, City & Pincode are mandatory.',
        'warning'
      );
      return;
    }
    if (
      form.workLocations.some((l) => l.pos.length === 0 || l.pos.some((p) => !p.poNumber.trim()))
    ) {
      setModal((m) => ({ ...m, tab: 'locations' }));
      toast('Missing Location PO', 'Every location needs at least one PO/SOW number.', 'warning');
      return;
    }

    if (form.leavePolicy.lwwPolicy) {
      const lwwIssues = validateLwwPolicy(form.leavePolicy.lwwPolicy);
      if (lwwIssues.length > 0) {
        setModal((m) => ({ ...m, tab: 'insurance' }));
        toast('LWW Policy Below Statutory Floor', lwwIssues.join(' '), 'warning');
        return;
      }
    }
    const cleanInsurance = normalizeInsuranceForForm(form.insurance);
    const ins = getInsuranceSummary(cleanInsurance);
    const normalizedPayload: Omit<ClientAccount, 'id'> = {
      ...form,
      gstin: gCheck.cleaned,
      panNumber: form.panNumber.trim().toUpperCase(),
      attendanceCycleStartDay: normalizeAttendanceStartDay(form.attendanceCycleStartDay),
      transferSetupFee: Math.max(0, Number(form.transferSetupFee) || 0),
      reimbursementServiceFeePercent: Math.max(0, Number(form.reimbursementServiceFeePercent) || 0),
      insurance: cleanInsurance,
    };

    if (modal.editId) {
      setClients((p) =>
        p.map((c) => (c.id === modal.editId ? { ...normalizedPayload, id: c.id } : c))
      );
      setAssociates((p) =>
        p.map((a) =>
          a.clientId === modal.editId
            ? {
                ...a,
                clientName: normalizedPayload.name,
                insuranceMonthlyCost: ins.total,
                insuranceTags: ins.tags,
              }
            : a
        )
      );
      toast('Client 360° Updated', `${normalizedPayload.name} saved & insurance synced to deployed associates.`);
    } else {
      const nextCode = getNextClientCode(clients);
      setClients((p) => [...p, { ...normalizedPayload, id: `cli-${Date.now()}`, clientCode: nextCode }]);
      toast('Client Onboarded', `${normalizedPayload.name} activated with Dual Sourcing/Transfer rate card.`);
    }
    setModal({ open: false, editId: null, tab: 'basic' });
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const sectionHdrCls = `text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 pb-1.5 border-b ${bdr}`;
  const formInsSummary = getInsuranceSummary(form.insurance);

  return (
    <>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Client 360°</h1>
          <PageInfoPopover
            dark={dark}
            summary={`Principal employer accounts • Next Code: ${getNextClientCode(clients)}`}
            items={[
              'CBIC-verified GSTIN & corporate PAN validation with auto-state mapping',
              'Dual Sourcing & Transfer/Payrolling rate cards with setup fees',
              'SEZ / LUT (0% IGST) work sites & client-specific attendance cut-off cycles',
              'Expandable multi-site PO / SOW budget & burn-rate monitoring',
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
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === 'cards' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Cards
            </button>
          </div>

          <ActionMenu
            label={selClientIds.length > 0 ? `Batch Studio (${selClientIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Import / Export Clients (.XLSX / .CSV)',
                subtitle: 'Multi-sheet Excel template with live dropdowns & 2 examples',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setBulkClientOpen(true),
              },
              {
                label: `Export Client Master (.XLSX — ${filteredClients.length})`,
                subtitle: 'Excel workbook with dropdowns & current rate cards',
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  if (filteredClients.length === 0) {
                    toast('No Clients to Export', 'Onboard at least one client first.', 'warning');
                    return;
                  }
                  downloadExcelWorkbook(`Apxio_Client_Master_${getTodayIso()}.xlsx`, {
                    schema: CLIENT_BULK_SCHEMA,
                    mode: 'full',
                    isTemplate: false,
                    rows: filteredClients.map((c) => ({
                      name: c.name,
                      gstin: c.gstin,
                      state: c.state,
                      industry: c.industry,
                      billingModel: c.billingModel,
                      serviceFeeType: c.serviceFeeType,
                      markupPercent: c.markupPercent,
                      paymentTermsDays: c.paymentTermsDays,
                      tdsSection: c.tdsSection,
                      contactName: c.contactName,
                      contactEmail: c.contactEmail,
                      siteLabel: c.workLocations[0]?.label ?? '',
                      poNumber: c.workLocations[0]?.pos[0]?.poNumber ?? '',
                    })),
                  });
                  toast('Client Master Exported (.xlsx)', `Downloaded ${filteredClients.length} client(s).`);
                },
              },
              {
                label: `Export Client Master (.CSV — ${filteredClients.length})`,
                subtitle: 'Download filtered clients, GSTIN & rate cards (.csv)',
                icon: <Download className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: exportClientsCsv,
              },
              ...(canDeleteRecord(activeUser)
                ? [
                    {
                      label: selClientIds.length > 0 ? `Delete Selected (${selClientIds.length})` : 'Delete Selected (Select rows first)',
                      subtitle: 'Super Admin only — removes unmapped client accounts safely',
                      icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                      disabled: selClientIds.length === 0,
                      onClick: handleBulkDeleteClients,
                    },
                  ]
                : []),
            ]}
          />
          <button
            type="button"
            onClick={() => setRollupModalTab('rollup')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Building2 className="w-3.5 h-3.5 text-amber-400" /> Parent Rollup &amp; Rate Cards
          </button>

          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Onboard Client
          </button>
        </div>
      </div>

      {/* Portfolio KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Active Client Accounts"
          value={`${clients.length}`}
          sub={`${portfolioStats.totalSites} mapped work locations`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Confirmed Associates"
          value={`${portfolioStats.confirmedHeadcount}`}
          sub={`Across ${clients.length} principal employer${clients.length === 1 ? '' : 's'}`}
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label={`Cycle Billing (${activeCycle})`}
          value={compactInr(portfolioStats.totalBilling)}
          sub="Live sync from Payroll Engine"
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Active POs / Burn Alerts"
          value={`${portfolioStats.totalPos} POs`}
          sub={
            portfolioStats.burnAlerts > 0
              ? `${portfolioStats.burnAlerts} PO(s) at ≥80% utilization`
              : 'All PO budgets healthy'
          }
          accent={portfolioStats.burnAlerts > 0 ? 'text-amber-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Search, State Filter, PO Burn Filter & Sort */}
      <div className={`flex flex-wrap items-center gap-2.5 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Client Name, GSTIN, PAN, Industry or SPOC..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'ALL' | 'Active' | 'Notice Period' | 'Exited');
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
        >
          <option value="ALL">All Statuses</option>
          <option value="Active">Active Clients</option>
          <option value="Notice Period">Notice Period</option>
          <option value="Exited">Exited / Archived</option>
        </select>

        <select
          value={stateFilter}
          onChange={(e) => {
            setStateFilter(e.target.value as 'ALL' | IndianState);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All States ({clients.length})</option>
          {STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as ClientSortKey);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
        >
          <option value="billing">Sort: Billing (High → Low)</option>
          <option value="headcount">Sort: Headcount (High → Low)</option>
          <option value="burn">Sort: Peak PO Burn %</option>
          <option value="name">Sort: Name (A → Z)</option>
        </select>

        <button
          type="button"
          onClick={() => {
            setBurnAlertOnly((v) => !v);
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
            burnAlertOnly
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
              : `${bdr} ${muted} hover:text-amber-400`
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" /> PO Burn ≥80%
        </button>
      </div>

      {/* 0-CLIENT EMPTY STATE */}
      {clients.length === 0 ? (
        <div className={`rounded-2xl border border-dashed p-12 text-center space-y-3 ${card}`}>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="text-base font-extrabold">No Clients Onboarded Yet</div>
          <p className={`text-xs max-w-md mx-auto ${muted}`}>
            Your clean Apxio workspace is ready. Onboard your first client with CBIC-verified GSTIN &amp;
            PAN, Dual Sourcing / Transfer rate cards, work locations, POs, and structured GMC coverage.
          </p>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Onboard Your First Client
          </button>
        </div>
      ) : viewMode === 'table' ? (
        /* VIEW 1: 2,500-SCALE PAGINATED OPERATIONS TABLE */
        <div className="space-y-3">
          {selClientIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/40 bg-indigo-600/10 px-4 py-2.5 text-xs">
              <div className="font-bold text-indigo-300">
                {selClientIds.length} client{selClientIds.length > 1 ? 's' : ''} selected
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportClientsCsv}
                  className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" /> Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleBulkDeleteClients}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Selected ({selClientIds.length})
                </button>
              </div>
            </div>
          )}
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-3 py-3.5 w-8">
                    <input
                      type="checkbox"
                      checked={pagedClients.length > 0 && pagedClients.every((c) => selClientIds.includes(c.id))}
                      onChange={(e) =>
                        setSelClientIds(e.target.checked ? pagedClients.map((c) => c.id) : [])
                      }
                      aria-label="Select all visible clients"
                    />
                  </th>
                  <th className="px-4 py-3.5">Client Account &amp; SPOC</th>
                  <th className="px-3 py-3.5">GSTIN, State &amp; Terms</th>
                  <th className="px-3 py-3.5">Headcount</th>
                  <th className="px-3 py-3.5">Dual Rate Card &amp; Ins</th>
                  <th className="px-3 py-3.5">Sites &amp; PO Health</th>
                  <th className="px-3 py-3.5 text-right">Billing &amp; Margin</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {pagedClients.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={`px-4 py-10 text-center ${muted}`}>
                      No clients match your search or filters.
                    </td>
                  </tr>
                ) : (
                  pagedClients.map((cli) => {
                    const ins = getInsuranceSummary(cli.insurance);
                    const isFixed = cli.serviceFeeType === 'Fixed Fee / Associate';
                    const m = clientMetricsMap.get(cli.id) ?? {
                      total: 0,
                      sourcing: 0,
                      transfer: 0,
                      billing: 0,
                      margin: 0,
                      marginPct: 0,
                      totalPos: 0,
                      peakBurnPct: 0,
                      burnAlertCount: 0,
                    };
                    const isExpanded = Boolean(expandedRows[cli.id]);
                    const hasSez = cli.workLocations.some((l) => l.isSezLut);

                    return (
                      <React.Fragment key={cli.id}>
                        <tr className="hover:bg-indigo-500/5">
                          <td className="px-3 py-3.5">
                            <input
                              type="checkbox"
                              checked={selClientIds.includes(cli.id)}
                              onChange={(e) =>
                                setSelClientIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, cli.id]))
                                    : prev.filter((id) => id !== cli.id)
                                )
                              }
                              aria-label={`Select ${cli.name}`}
                            />
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => toggleRowExpand(cli.id)}
                                className={`rounded-md border p-1 cursor-pointer ${bdr} ${muted} hover:text-indigo-400`}
                                title="Expand Work Locations & PO Burn"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {cli.clientCode && (
                                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-indigo-300">
                                      {cli.clientCode}
                                    </span>
                                  )}
                                  <span className="font-extrabold leading-snug">{cli.name}</span>
                                  {cli.status && cli.status !== 'Active' && (
                                    <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                      cli.status === 'Exited'
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}>
                                      {cli.status}
                                    </span>
                                  )}
                                  {hasSez && (
                                    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                      SEZ / LUT
                                    </span>
                                  )}
                                </div>
                                <div className={`text-[11px] ${muted}`}>
                                  {cli.industry || 'Staffing Client'} • SPOC: {cli.contactName || '—'}
                                  {cli.onboardingDate ? ` • MSA ${cli.onboardingDate}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3.5 font-mono">
                            <div className="font-bold">{cli.gstin}</div>
                            <div className={`font-sans text-[10px] mt-0.5 ${muted}`}>
                              {cli.state} • Net {cli.paymentTermsDays}d • {cli.tdsSection} ({cli.tdsRate}%)
                              {normalizeAttendanceStartDay(cli.attendanceCycleStartDay) > 1
                                ? ` • Att: ${formatAttendanceCycleLabel(cli.attendanceCycleStartDay)}`
                                : ''}
                            </div>
                          </td>

                          <td className="px-3 py-3.5 font-mono">
                            <div className="font-extrabold">{m.total} Active</div>
                            <div className={`font-sans text-[10px] ${muted}`}>
                              {m.sourcing} Src • {m.transfer} Trf
                            </div>
                          </td>

                          <td className="px-3 py-3.5 font-mono text-[11px]">
                            <div className="flex flex-wrap gap-1.5">
                              <span className="text-indigo-400 font-bold">
                                Src {isFixed ? inr(cli.serviceFeeFixed) : `${cli.markupPercent}%`}
                              </span>
                              <span className={muted}>|</span>
                              <span className="text-teal-400 font-bold">
                                Trf {isFixed ? inr(cli.transferServiceFeeFixed) : `${cli.transferMarkupPercent}%`}
                              </span>
                            </div>
                            <div className={`font-sans text-[10px] mt-0.5 ${muted}`}>
                              Ins <span className="font-mono text-fuchsia-400">{inr(ins.total)}/mo</span> •{' '}
                              {cli.leavePolicy.casualLeaves}/{cli.leavePolicy.sickLeaves}/{cli.leavePolicy.earnedLeaves} Lv
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <button
                              type="button"
                              onClick={() => toggleRowExpand(cli.id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                                m.burnAlertCount > 0
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                                  : `${bdr} text-cyan-400 hover:bg-indigo-500/10`
                              }`}
                            >
                              {m.burnAlertCount > 0 && <AlertTriangle className="w-3 h-3" />}
                              <span>
                                {cli.workLocations.length} Site{cli.workLocations.length === 1 ? '' : 's'} • {m.totalPos} PO{m.totalPos === 1 ? '' : 's'}
                              </span>
                              <span className="font-mono">({m.peakBurnPct}%)</span>
                            </button>
                          </td>

                          <td className="px-3 py-3.5 text-right font-mono">
                            <div className="font-extrabold text-indigo-400">{compactInr(m.billing)}</div>
                            <div className="text-[10px] text-emerald-400 font-bold">
                              {m.marginPct}% ({inr(m.margin)})
                            </div>
                          </td>

                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditModal(cli)}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" /> 360°
                              </button>
                              {cli.status === 'Exited' ? (
                                activeUser.role === 'Super Admin' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setClients((prev) =>
                                        prev.map((c) =>
                                          c.id === cli.id
                                            ? { ...c, status: 'Active', exitDate: undefined, exitReason: undefined }
                                            : c
                                        )
                                      );
                                      logAudit(activeUser.fullName, `Reactivated exited client ${cli.name} (${cli.clientCode ?? cli.id})`);
                                      toast('Client Reactivated', `${cli.name} is Active again.`);
                                    }}
                                    className="rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 p-1.5 text-emerald-400 cursor-pointer"
                                    title="Reactivate Client"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExitClientModal({
                                      client: cli,
                                      status: cli.status === 'Notice Period' ? 'Exited' : 'Notice Period',
                                      exitDate: cli.exitDate || getTodayIso(),
                                      exitReason: cli.exitReason || '',
                                    })
                                  }
                                  className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 p-1.5 text-amber-300 cursor-pointer"
                                  title="Offboard / Exit Client"
                                >
                                  <LogOut className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteClientTarget(cli)}
                                className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                                title="Delete Client Account"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className={dark ? 'bg-slate-950/60' : 'bg-slate-50/90'}>
                            <td colSpan={7} className="px-6 py-4">
                              <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className="font-extrabold text-indigo-400 flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5" /> Work Locations &amp; PO Utilization — {cli.name}
                                  </span>
                                  <span className={`font-mono ${muted}`}>
                                    PAN: {cli.panNumber} • Guarantee: {cli.replacementGuaranteeDays}d • Src Onboard: {inr(cli.onboardingFee)} • Trf Setup: {inr(cli.transferSetupFee ?? 0)} • {ins.tags.join(', ') || 'No Insurance'}
                                  </span>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                  {cli.workLocations.map((loc) => (
                                    <div key={loc.id} className={`rounded-xl border p-3 space-y-2 ${card}`}>
                                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                                        <span className="font-bold inline-flex items-center gap-1.5">
                                          {loc.label}
                                          {loc.isSezLut && (
                                            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                              SEZ / LUT (0%)
                                            </span>
                                          )}
                                        </span>
                                        <span className={`text-[11px] ${muted}`}>
                                          {loc.address}, {loc.city}, {loc.state} — {loc.pincode}
                                        </span>
                                      </div>
                                      <div className="space-y-1.5">
                                        {loc.pos.map((po) => {
                                          const burnPct =
                                            po.poBudget > 0
                                              ? Math.min(100, Math.round((po.poUtilized / po.poBudget) * 100))
                                              : 0;
                                          const highBurn = burnPct >= 80;
                                          return (
                                            <div
                                              key={po.id}
                                              className={`rounded-lg border p-2 ${
                                                highBurn ? 'border-amber-500/40 bg-amber-500/5' : bdr
                                              }`}
                                            >
                                              <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px]">
                                                <span className="font-bold text-indigo-300">
                                                  {po.poType}: {po.poNumber}{' '}
                                                  <span className={muted}>• Exp {po.poExpiryDate}</span>
                                                </span>
                                                <span
                                                  className={
                                                    highBurn
                                                      ? 'text-amber-400 font-bold inline-flex items-center gap-1'
                                                      : 'text-emerald-400 font-bold'
                                                  }
                                                >
                                                  {highBurn && <AlertTriangle className="w-3 h-3" />}
                                                  {compactInr(po.poUtilized)} / {compactInr(po.poBudget)} ({burnPct}%)
                                                </span>
                                              </div>
                                              <div className="h-1.5 mt-1 rounded-full bg-slate-800 overflow-hidden">
                                                <div
                                                  className={`h-full rounded-full ${
                                                    highBurn ? 'bg-amber-500' : 'bg-indigo-500'
                                                  }`}
                                                  style={{ width: `${burnPct}%` }}
                                                />
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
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
                {filteredClients.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, filteredClients.length)}
              </strong>{' '}
              of <strong className="font-mono">{filteredClients.length}</strong> client account
              {filteredClients.length === 1 ? '' : 's'}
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
        </div>
      ) : (
        /* VIEW 2: PAGINATED CLIENT CARDS VIEW */
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {pagedClients.length === 0 ? (
              <div className={`xl:col-span-2 rounded-2xl border p-10 text-center text-xs ${card} ${muted}`}>
                No clients match your search or state filter.
              </div>
            ) : (
              pagedClients.map((cli) => {
                const ins = getInsuranceSummary(cli.insurance);
                const isFixed = cli.serviceFeeType === 'Fixed Fee / Associate';
                const m = clientMetricsMap.get(cli.id) ?? {
                  total: 0,
                  sourcing: 0,
                  transfer: 0,
                  billing: 0,
                  margin: 0,
                  marginPct: 0,
                  totalPos: 0,
                  peakBurnPct: 0,
                  burnAlertCount: 0,
                };
                const isLocCollapsed = Boolean(collapsedLocations[cli.id]);

                return (
                  <div key={cli.id} className={`rounded-2xl border p-5 space-y-4 ${card}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            {cli.clientCode && (
                              <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] font-extrabold text-indigo-300">
                                {cli.clientCode}
                              </span>
                            )}
                            <h3 className="text-lg font-extrabold leading-tight">{cli.name}</h3>
                            <span className="rounded-md bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-400">
                              {cli.state}
                            </span>
                            <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-400">
                              {m.totalPos} PO{m.totalPos === 1 ? '' : 's'}
                            </span>
                          </div>
                          <p className={`text-xs mt-0.5 ${muted}`}>
                            {cli.industry} • SPOC: <strong>{cli.contactName}</strong>
                            {cli.onboardingDate ? ` • Onboarded: ${cli.onboardingDate}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(cli)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white shadow cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit 360°
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteClientTarget(cli)}
                          className="rounded-xl bg-rose-500/15 hover:bg-rose-500/25 p-2 text-rose-400 cursor-pointer"
                          title="Delete Client Account"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-xs">
                      <div className={`rounded-xl border px-3 py-2 ${bdr}`}>
                        <div className={`text-[10px] font-semibold flex items-center gap-1 ${muted}`}>
                          <Users className="w-3 h-3 text-cyan-400" /> Headcount
                        </div>
                        <div className="font-mono font-extrabold text-sm mt-0.5">{m.total} Active</div>
                        <div className={`text-[10px] ${muted}`}>
                          {m.sourcing} Src • {m.transfer} Trf
                        </div>
                      </div>
                      <div className={`rounded-xl border px-3 py-2 ${bdr}`}>
                        <div className={`text-[10px] font-semibold ${muted}`}>Billing ({activeCycle})</div>
                        <div className="font-mono font-extrabold text-sm text-indigo-400 mt-0.5">
                          {compactInr(m.billing)}
                        </div>
                        <div className={`text-[10px] ${muted}`}>Net {cli.paymentTermsDays}d</div>
                      </div>
                      <div className={`rounded-xl border px-3 py-2 ${bdr}`}>
                        <div className={`text-[10px] font-semibold ${muted}`}>Gross Margin</div>
                        <div className="font-mono font-extrabold text-sm text-emerald-400 mt-0.5">
                          {m.marginPct}%
                        </div>
                        <div className={`text-[10px] ${muted}`}>{inr(m.margin)}/mo</div>
                      </div>
                    </div>

                    <div className={`grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border p-3.5 text-xs ${bdr}`}>
                      <div>
                        <div className={`text-[10px] uppercase font-bold ${muted}`}>GSTIN</div>
                        <div className="font-mono font-bold mt-0.5">{cli.gstin}</div>
                      </div>
                      <div>
                        <div className={`text-[10px] uppercase font-bold ${muted}`}>PAN</div>
                        <div className="font-mono font-bold mt-0.5">{cli.panNumber}</div>
                      </div>
                      <div>
                        <div className={`text-[10px] uppercase font-bold ${muted}`}>TDS &amp; Guarantee</div>
                        <div className="font-mono font-bold text-amber-400 mt-0.5">
                          {cli.tdsSection} ({cli.tdsRate}%) • {cli.replacementGuaranteeDays}d
                        </div>
                      </div>
                      <div>
                        <div className={`text-[10px] uppercase font-bold ${muted}`}>Sourcing Rate</div>
                        <div className="font-mono font-bold text-indigo-400 mt-0.5">
                          {isFixed ? `${inr(cli.serviceFeeFixed)}/Asc` : `${cli.markupPercent}%`}
                        </div>
                        <div className={`text-[10px] ${muted}`}>Onboard: {inr(cli.onboardingFee)}</div>
                      </div>
                      <div>
                        <div className={`text-[10px] uppercase font-bold ${muted}`}>Transfer Rate</div>
                        <div className="font-mono font-bold text-teal-400 mt-0.5">
                          {isFixed ? `${inr(cli.transferServiceFeeFixed)}/Asc` : `${cli.transferMarkupPercent}%`}
                        </div>
                        <div className={`text-[10px] ${muted}`}>
                          Setup Fee: {inr(cli.transferSetupFee ?? 0)}
                        </div>
                      </div>
                      <div>
                        <div className={`text-[10px] uppercase font-bold ${muted}`}>Insurance</div>
                        <div className="font-mono font-bold text-fuchsia-400 mt-0.5">{inr(ins.total)}/mo</div>
                        <div className={`text-[10px] truncate ${muted}`} title={ins.tags.join(', ')}>
                          {cli.insurance.gmcEnabled ? cli.insurance.gmcSumInsured : 'GMC Off'}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedLocations((prev) => ({ ...prev, [cli.id]: !prev[cli.id] }))
                        }
                        className="w-full flex items-center justify-between font-bold cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-indigo-400" />
                          Work Locations ({cli.workLocations.length}) &amp; PO Burn-Rate
                        </span>
                        <span className={`inline-flex items-center gap-1 text-[11px] ${muted}`}>
                          {isLocCollapsed ? 'Show Sites' : 'Hide Sites'}
                          {isLocCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                        </span>
                      </button>

                      {!isLocCollapsed &&
                        cli.workLocations.map((loc) => (
                          <div key={loc.id} className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                            <div className="flex flex-wrap items-baseline justify-between gap-1">
                              <span className="font-bold inline-flex items-center gap-1.5">
                                {loc.label}
                                {loc.isSezLut && (
                                  <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                    SEZ / LUT (0%)
                                  </span>
                                )}
                              </span>
                              <span className={`text-[11px] ${muted}`}>
                                {loc.address}, {loc.city}, {loc.state} — {loc.pincode}
                              </span>
                            </div>
                            <div className="space-y-1.5">
                              {loc.pos.map((po) => {
                                const burnPct =
                                  po.poBudget > 0
                                    ? Math.min(100, Math.round((po.poUtilized / po.poBudget) * 100))
                                    : 0;
                                const highBurn = burnPct >= 80;
                                return (
                                  <div
                                    key={po.id}
                                    className={`rounded-lg border p-2 ${
                                      highBurn ? 'border-amber-500/40 bg-amber-500/5' : bdr
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px]">
                                      <span className="font-bold text-indigo-300">
                                        {po.poType}: {po.poNumber}{' '}
                                        <span className={muted}>• Exp {po.poExpiryDate}</span>
                                      </span>
                                      <span
                                        className={
                                          highBurn
                                            ? 'text-amber-400 font-bold inline-flex items-center gap-1'
                                            : 'text-emerald-400 font-bold'
                                        }
                                      >
                                        {highBurn && <AlertTriangle className="w-3 h-3" />}
                                        {compactInr(po.poUtilized)} / {compactInr(po.poBudget)} ({burnPct}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 mt-1 rounded-full bg-slate-800 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          highBurn ? 'bg-amber-500' : 'bg-indigo-500'
                                        }`}
                                        style={{ width: `${burnPct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {totalPages > 1 && (
            <div className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs ${card}`}>
              <span className={muted}>
                Page <strong className="font-mono">{safePage}</strong> of{' '}
                <strong className="font-mono">{totalPages}</strong> ({filteredClients.length} clients)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={`rounded-lg border px-2.5 py-1 font-bold ${
                    safePage <= 1 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                  } ${bdr}`}
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className={`rounded-lg border px-2.5 py-1 font-bold ${
                    safePage >= totalPages ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                  } ${bdr}`}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CLIENT 360° EDIT / ONBOARD MODAL */}
      {modal.open && (
        <Modal
          title={modal.editId ? `Client 360° — ${form.name}` : 'Onboard New Client'}
          subtitle="CBIC-validated GSTIN & PAN (safe multi-entity same-PAN support), dual rate cards, SEZ/LUT & structured GMC"
          onClose={() => setModal({ open: false, editId: null, tab: 'basic' })}
          dark={dark}
          maxW="max-w-3xl"
        >
          <form onSubmit={saveClient} className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['basic', '1. Profile, Tax & Dual Costing'],
                  ['locations', `2. Work Locations & POs (${form.workLocations.length})`],
                  ['insurance', '3. Insurance & Leave Policy'],
                  ['holidays', `4. Holiday Calendar (${modal.editId ? holidaysForClient(modal.editId).length : 0})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => setModal((m) => ({ ...m, tab: k }))}
                  className={`rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
                    modal.tab === k ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {modal.tab === 'basic' && (
              <div className="space-y-3">
                <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
                  <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                    <span>1. Legal &amp; Tax Identity (Strict Indian CBIC Validation)</span>
                    <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
                  </summary>
                  <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {modal.editId && (
                      <div>
                        <label className={fieldLabelCls}>
                          {activeUser.role === 'Super Admin'
                            ? 'Client Code (Auto / Super Admin Custom)'
                            : 'Client Code (Auto-Allotted)'}
                        </label>
                        <input
                          value={form.clientCode ?? ''}
                          disabled={activeUser.role !== 'Super Admin'}
                          placeholder="Auto (CLI-001)"
                          onChange={(e) => {
                            if (activeUser.role !== 'Super Admin') return;
                            setForm({ ...form, clientCode: e.target.value.toUpperCase() });
                          }}
                          className={`w-full rounded-xl border px-3 py-2 font-mono disabled:opacity-60 ${inp}`}
                        />
                      </div>
                    )}
                    <div>
                      <label className={fieldLabelCls}>Client Legal Name *</label>
                      <input
                        required
                        placeholder="e.g. HDFC Bank Ltd."
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Industry / Sector</label>
                      <input
                        list="master-client-industries"
                        placeholder="e.g. BFSI & Retail Banking"
                        value={form.industry}
                        onChange={(e) => setForm({ ...form, industry: e.target.value })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      />
                      {masterIndustries.length > 0 && (
                        <datalist id="master-client-industries">
                          {masterIndustries.map((ind) => (
                            <option key={ind} value={ind} />
                          ))}
                        </datalist>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold">
                          GSTIN (15-Char — Auto-Fills PAN &amp; State) *
                        </label>
                        <span
                          className={`font-mono text-[10px] font-bold ${
                            form.gstin.length === 15 && gstinCheck.valid
                              ? 'text-emerald-400'
                              : muted
                          }`}
                        >
                          {form.gstin.length}/15
                        </span>
                      </div>
                      <input
                        required
                        maxLength={15}
                        placeholder="e.g. 27AAACH2702H1Z0"
                        value={form.gstin}
                        onChange={(e) => handleGstinChange(e.target.value)}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp} ${
                          form.gstin.length > 0 && !gstinCheck.valid ? 'border-rose-500/70' : ''
                        }`}
                      />
                      {form.gstin.length > 0 && !gstinCheck.valid && (
                        <div className="mt-1 text-[10px] font-semibold text-rose-400">
                          {gstinCheck.error}
                        </div>
                      )}
                      {gstinCheck.valid && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            State {gstinCheck.stateCode} ({gstinCheck.derivedState}) • PAN {gstinCheck.derivedPan}
                          </span>
                          {gstinCheck.checksumValid ? (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono font-bold text-emerald-400">
                              CBIC Checksum OK
                            </span>
                          ) : (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono font-bold text-amber-400">
                              Check 15th Char (Exp: {gstinCheck.expectedChecksum})
                            </span>
                          )}
                        </div>
                      )}
                      {gstinCheck.valid && gstinCheck.warning && (
                        <div className="mt-1 text-[10px] text-amber-400 font-semibold">
                          ⚠ {gstinCheck.warning}
                        </div>
                      )}
                      {sameGstinClient && (
                        <div className="mt-1 text-[10px] text-cyan-400 font-semibold">
                          ℹ Note: GSTIN also mapped to "{sameGstinClient.name}" (allowed for separate rate cards / divisions).
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold">
                          Corporate PAN (5L–4D–1L) *
                        </label>
                        <span
                          className={`font-mono text-[10px] font-bold ${
                            form.panNumber.length === 10 && panCheck.valid
                              ? 'text-emerald-400'
                              : muted
                          }`}
                        >
                          {form.panNumber.length}/10
                        </span>
                      </div>
                      <input
                        required
                        maxLength={10}
                        placeholder="e.g. AAACH2702H"
                        value={form.panNumber}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            panNumber: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10),
                          })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp} ${
                          form.panNumber.length > 0 && !panCheck.valid ? 'border-rose-500/70' : ''
                        }`}
                      />
                      {form.panNumber.length > 0 && !panCheck.valid && (
                        <div className="mt-1 text-[10px] font-semibold text-rose-400">
                          {panCheck.error}
                        </div>
                      )}
                      {panCheck.valid && (
                        <div className="mt-1 text-[10px] font-semibold text-emerald-400 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Valid PAN Format
                          </span>
                          {samePanCount > 0 && (
                            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                              Shared with {samePanCount} other state/entity account{samePanCount === 1 ? '' : 's'} (Allowed)
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className={fieldLabelCls}>
                        Primary Billing State (Code: {STATE_GST_CODES[form.state]} • CGST+SGST vs. IGST)
                      </label>
                      <select
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value as IndianState })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      >
                        {STATES.map((s) => {
                          const effState = (form.billingOfficeId
                            ? agencyOffices.find((o) => o.id === form.billingOfficeId)?.state
                            : agencyOffices.find((o) => o.isDefault)?.state) ?? getClientBillingOffice().state;
                          return (
                            <option key={s} value={s}>
                              {STATE_GST_CODES[s]} — {s} ({s === effState ? 'Intra-State CGST+SGST' : 'Inter-State IGST'})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Income Tax TDS Section</label>
                      <select
                        value={form.tdsSection}
                        onChange={(e) => {
                          const sec = e.target.value as '194C' | '194J';
                          setForm({ ...form, tdsSection: sec, tdsRate: sec === '194C' ? 2 : 10 });
                        }}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      >
                        <option value="194C">u/s 194C — 2% (General Staffing)</option>
                        <option value="194J">u/s 194J — 10% (IT / Technical)</option>
                      </select>
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Apxio Billing Office / Branch</label>
                      <select
                        value={form.billingOfficeId ?? ''}
                        onChange={(e) =>
                          setForm({ ...form, billingOfficeId: e.target.value || undefined })
                        }
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      >
                        <option value="">Default HQ Office</option>
                        {agencyOffices.map((off) => (
                          <option key={off.id} value={off.id}>
                            {off.officeLabel} ({off.state} • {off.gstin.slice(0, 2)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1 text-indigo-400">
                        Multi-State GST Billing Model *
                      </label>
                      <select
                        value={form.billingModel ?? 'Centralized HQ'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            billingModel: e.target.value as 'Centralized HQ' | 'Site-Wise Billing',
                          })
                        }
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      >
                        <option value="Centralized HQ">Centralized HQ (All sites billed to HQ GSTIN &amp; State)</option>
                        <option value="Site-Wise Billing">Site-Wise Billing (Bill to Deployment Site GSTIN &amp; State)</option>
                      </select>
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Client Onboarding / MSA Start Date *</label>
                      <DatePicker
                        value={form.onboardingDate ?? ''}
                        onChange={(iso) => setForm({ ...form, onboardingDate: iso })}
                        dark={dark}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={fieldLabelCls}>
                        Attendance Cut-Off Cycle (Drives Daily Attendance Calendar &amp; Payroll Days)
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={
                            customCutoffMode ||
                            !ATTENDANCE_CYCLE_PRESETS.some(
                              (p) => p.startDay === normalizeAttendanceStartDay(form.attendanceCycleStartDay)
                            )
                              ? 'CUSTOM'
                              : String(normalizeAttendanceStartDay(form.attendanceCycleStartDay))
                          }
                          onChange={(e) => {
                            if (e.target.value === 'CUSTOM') {
                              const cur = normalizeAttendanceStartDay(form.attendanceCycleStartDay);
                              const nextDay = cur === 1 ? 25 : cur;
                              setCustomCutoffMode(true);
                              setCustomCutoffText(String(nextDay));
                              setForm({ ...form, attendanceCycleStartDay: nextDay });
                            } else {
                              const presetDay = Number(e.target.value);
                              setCustomCutoffMode(false);
                              setCustomCutoffText(String(presetDay));
                              setForm({ ...form, attendanceCycleStartDay: presetDay });
                            }
                          }}
                          className={`flex-1 min-w-[220px] rounded-xl border px-3 py-2 ${inp}`}
                        >
                          {ATTENDANCE_CYCLE_PRESETS.map((p) => (
                            <option key={p.startDay} value={String(p.startDay)}>
                              {p.label}
                            </option>
                          ))}
                          <option value="CUSTOM">Custom Start Day (1–28)...</option>
                        </select>
                        {(customCutoffMode ||
                          !ATTENDANCE_CYCLE_PRESETS.some(
                            (p) => p.startDay === normalizeAttendanceStartDay(form.attendanceCycleStartDay)
                          )) && (
                          <div className="flex items-center gap-1.5">
                            <span className={`text-[11px] font-semibold ${muted}`}>Start Day:</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={2}
                              aria-label="Custom Attendance Start Day (1 to 28)"
                              value={customCutoffText}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                                setCustomCutoffText(digits);
                                if (digits.length > 0) {
                                  const parsed = Number(digits);
                                  if (parsed >= 1 && parsed <= 28) {
                                    setForm({ ...form, attendanceCycleStartDay: parsed });
                                  }
                                }
                              }}
                              onBlur={() => {
                                const clamped = normalizeAttendanceStartDay(Number(customCutoffText) || 1);
                                setCustomCutoffText(String(clamped));
                                setForm({ ...form, attendanceCycleStartDay: clamped });
                              }}
                              placeholder="1–28"
                              className={`w-20 rounded-xl border px-2.5 py-2 font-mono text-center ${inp}`}
                            />
                          </div>
                        )}
                        <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1.5 font-mono text-[11px] font-bold text-cyan-300">
                          Window: {formatAttendanceCycleLabel(form.attendanceCycleStartDay)}
                        </span>
                      </div>
                    </div>
                  </div>
                </details>

                <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
                  <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                    <span>2. Dual Rate Card (Sourcing vs. Transfer) &amp; Commercial Terms</span>
                    <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
                  </summary>
                  <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={fieldLabelCls}>Service Fee Billing Model</label>
                      <select
                        value={form.serviceFeeType}
                        onChange={(e) => setForm({ ...form, serviceFeeType: e.target.value as ServiceFeeType })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      >
                        <option>% Markup on CTC</option>
                        <option>Fixed Fee / Associate</option>
                        <option>Rate Card</option>
                        <option>% on Gross</option>
                      </select>
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Invoice Payment Terms (Net Days)</label>
                      <NumberInput
                        min={0}
                        value={form.paymentTermsDays}
                        onValueChange={(__num) =>
                          setForm({ ...form, paymentTermsDays: Math.max(0, __num || 0) })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1 text-indigo-400">
                        Sourcing Fee ({form.serviceFeeType === 'Fixed Fee / Associate' ? '₹ / Associate' : '% Markup'})
                      </label>
                      <NumberInput
                        step="0.1"
                        value={
                          form.serviceFeeType === 'Fixed Fee / Associate'
                            ? form.serviceFeeFixed
                            : form.markupPercent
                        }
                        onValueChange={(__num) =>
                          setForm(
                            form.serviceFeeType === 'Fixed Fee / Associate'
                              ? { ...form, serviceFeeFixed: Math.max(0, __num || 0) }
                              : { ...form, markupPercent: Math.max(0, __num || 0) }
                          )
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1 text-teal-400">
                        Transfer / Payrolling Fee ({form.serviceFeeType === 'Fixed Fee / Associate' ? '₹ / Associate' : '% Markup'})
                      </label>
                      <NumberInput
                        step="0.1"
                        value={
                          form.serviceFeeType === 'Fixed Fee / Associate'
                            ? form.transferServiceFeeFixed
                            : form.transferMarkupPercent
                        }
                        onValueChange={(__num) =>
                          setForm(
                            form.serviceFeeType === 'Fixed Fee / Associate'
                              ? { ...form, transferServiceFeeFixed: Math.max(0, __num || 0) }
                              : { ...form, transferMarkupPercent: Math.max(0, __num || 0) }
                          )
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>One-Time Onboarding Fee (₹ — Sourcing Only)</label>
                      <NumberInput
                        min={0}
                        value={form.onboardingFee}
                        onValueChange={(__num) =>
                          setForm({ ...form, onboardingFee: Math.max(0, __num || 0) })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1 text-teal-400">
                        One-Time Transfer / Migration Setup Fee (₹ — Optional, Default ₹0)
                      </label>
                      <NumberInput
                        min={0}
                        placeholder="0 (Use for paid Vendor Takeovers)"
                        value={form.transferSetupFee ?? 0}
                        onValueChange={(__num) =>
                          setForm({ ...form, transferSetupFee: Math.max(0, __num || 0) })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1 text-cyan-400">
                        Reimbursement Service Fee (% — Default 0%)
                      </label>
                      <NumberInput
                        min={0}
                        max={25}
                        step={0.5}
                        allowDecimal
                        placeholder="0"
                        value={form.reimbursementServiceFeePercent ?? 0}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            reimbursementServiceFeePercent: Math.max(0, Math.min(25, __num || 0)),
                          })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Replacement Guarantee Window (Days — Sourcing Only)</label>
                      <NumberInput
                        min={0}
                        value={form.replacementGuaranteeDays}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            replacementGuaranteeDays: Math.max(0, __num || 0),
                          })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                  </div>
                </details>

                <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
                  <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-cyan-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                    <span>3. Primary Client SPOC (Point of Contact)</span>
                    <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
                  </summary>
                  <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={fieldLabelCls}>SPOC Full Name</label>
                      <input
                        placeholder="e.g. Siddharth Menon"
                        value={form.contactName}
                        onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      />

                    </div>
                    <div>
                      <label className={fieldLabelCls}>
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 text-indigo-400" /> SPOC Email Address
                        </span>
                      </label>
                      <input
                        type="email"
                        placeholder="e.g. name@client.com"
                        value={form.contactEmail}
                        onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      />
                    </div>
                  </div>
                </details>
              </div>
            )}

            {modal.tab === 'locations' && (
              <div className="space-y-4">
                {form.workLocations.map((loc, idx) => (
                  <div key={loc.id} className={`rounded-xl border p-3.5 space-y-3 ${bdr}`}>
                    <div className="flex justify-between items-center pb-2 border-b border-inherit">
                      <span className="font-extrabold text-indigo-400 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" /> Work Location #{idx + 1}
                      </span>
                      {form.workLocations.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.filter((x) => x.id !== loc.id),
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-400 font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove Site
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className={fieldLabelCls}>Site Label *</label>
                        <input
                          placeholder="e.g. Mumbai BKC HQ"
                          value={loc.label}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.map((x) =>
                                x.id === loc.id ? { ...x, label: e.target.value } : x
                              ),
                            })
                          }
                          className={`w-full rounded-lg border px-2.5 py-1.5 ${inp}`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={fieldLabelCls}>Full Street Address *</label>
                        <input
                          placeholder="Plot / Building / Area"
                          value={loc.address}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.map((x) =>
                                x.id === loc.id ? { ...x, address: e.target.value } : x
                              ),
                            })
                          }
                          className={`w-full rounded-lg border px-2.5 py-1.5 ${inp}`}
                        />
                      </div>
                      <div>
                        <label className={fieldLabelCls}>City *</label>
                        <input
                          placeholder="e.g. Mumbai"
                          value={loc.city}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.map((x) =>
                                x.id === loc.id ? { ...x, city: e.target.value } : x
                              ),
                            })
                          }
                          className={`w-full rounded-lg border px-2.5 py-1.5 ${inp}`}
                        />
                      </div>
                      <div>
                        <label className={fieldLabelCls}>Deployment State (PT / LWF / Min Wage)</label>
                        <select
                          value={loc.state}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.map((x) =>
                                x.id === loc.id ? { ...x, state: e.target.value as IndianState } : x
                              ),
                            })
                          }
                          className={`w-full rounded-lg border px-2.5 py-1.5 ${inp}`}
                        >
                          {STATES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={fieldLabelCls}>Pincode *</label>
                        <input
                          placeholder="e.g. 400051"
                          value={loc.pincode}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.map((x) =>
                                x.id === loc.id ? { ...x, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) } : x
                              ),
                            })
                          }
                          className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-cyan-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(loc.isSezLut)}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                workLocations: form.workLocations.map((x) =>
                                  x.id === loc.id ? { ...x, isSezLut: e.target.checked } : x
                                ),
                              })
                            }
                          />
                          SEZ Unit / Developer Site (Zero-Rated 0% IGST under LUT — NIC e-Invoice SupTyp: SEZWOP)
                        </label>
                      </div>
                      {(form.billingModel ?? 'Centralized HQ') === 'Site-Wise Billing' && (
                        <>
                          <div>
                            <label className="block text-[10px] font-bold mb-1 text-indigo-300">
                              Site Bill-To State (Override)
                            </label>
                            <select
                              value={loc.billingState ?? loc.state}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  workLocations: form.workLocations.map((x) =>
                                    x.id === loc.id
                                      ? { ...x, billingState: e.target.value as IndianState }
                                      : x
                                  ),
                                })
                              }
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inp}`}
                            >
                              {STATES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold mb-1 text-indigo-300">
                              Site Bill-To GSTIN (Optional — defaults to HQ GSTIN)
                            </label>
                            <input
                              placeholder={`e.g. ${STATE_GST_CODES[loc.billingState ?? loc.state] ?? '27'}ABCDE1234F1Z5`}
                              value={loc.billingGstin ?? ''}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  workLocations: form.workLocations.map((x) =>
                                    x.id === loc.id
                                      ? { ...x, billingGstin: e.target.value.toUpperCase().slice(0, 15) }
                                      : x
                                  ),
                                })
                              }
                              className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inp}`}
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <div className="space-y-2 pt-2">
                      <div className="flex justify-between items-center text-[11px] font-bold text-cyan-400">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="w-3.5 h-3.5" /> Mapped POs / SOWs ({loc.pos.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              workLocations: form.workLocations.map((x) =>
                                x.id === loc.id
                                  ? {
                                      ...x,
                                      pos: [
                                        ...x.pos,
                                        {
                                          id: `po-${Date.now()}`,
                                          poType: 'PO',
                                          poNumber: '',
                                          poExpiryDate: addMonths(getTodayIso(), 12),
                                          poBudget: 15_00_000,
                                          poUtilized: 0,
                                        },
                                      ],
                                    }
                                  : x
                              ),
                            })
                          }
                          className="rounded-lg bg-cyan-500/15 px-2.5 py-1 text-cyan-400 hover:bg-cyan-500/25 cursor-pointer"
                        >
                          + Add PO / SOW
                        </button>

                      </div>

                      <div className={`hidden sm:grid grid-cols-12 gap-2 text-[10px] font-bold uppercase px-1 ${muted}`}>
                        <span className="col-span-1">Type</span>
                        <span className="col-span-3">PO / SOW Number *</span>
                        <span className="col-span-3">Expiry Date</span>
                        <span className="col-span-2">Total Budget (₹)</span>
                        <span className="col-span-2">Utilized (₹)</span>
                        <span className="col-span-1 text-right">Del</span>
                      </div>

                      {loc.pos.map((po) => (
                        <div key={po.id} className="grid grid-cols-12 gap-2 items-center">
                          <select
                            aria-label="PO Type"
                            value={po.poType}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                workLocations: form.workLocations.map((x) =>
                                  x.id === loc.id
                                    ? {
                                        ...x,
                                        pos: x.pos.map((p) =>
                                          p.id === po.id ? { ...p, poType: e.target.value as 'PO' | 'SOW' } : p
                                        ),
                                      }
                                    : x
                                ),
                              })
                            }
                            className={`col-span-3 sm:col-span-1 rounded-lg border px-1.5 py-1.5 ${inp}`}
                          >
                            <option>PO</option>
                            <option>SOW</option>
                          </select>
                          <input
                            aria-label="PO Number"
                            placeholder="PO Number *"
                            value={po.poNumber}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                workLocations: form.workLocations.map((x) =>
                                  x.id === loc.id
                                    ? {
                                        ...x,
                                        pos: x.pos.map((p) =>
                                          p.id === po.id ? { ...p, poNumber: e.target.value } : p
                                        ),
                                      }
                                    : x
                                ),
                              })
                            }
                            className={`col-span-9 sm:col-span-3 rounded-lg border px-2 py-1.5 font-mono ${inp}`}
                          />
                          <div className="col-span-5 sm:col-span-3">
                          <DatePicker
                            value={po.poExpiryDate}
                            onChange={(iso) =>
                              setForm({
                                ...form,
                                workLocations: form.workLocations.map((x) =>
                                  x.id === loc.id
                                    ? {
                                        ...x,
                                        pos: x.pos.map((p) => (p.id === po.id ? { ...p, poExpiryDate: iso } : p)),
                                      }
                                    : x
                                ),
                              })
                            }
                            dark={dark}
                          />
                        </div>
                          <NumberInput
                            aria-label="PO Budget"
                            min={0}
                            value={po.poBudget}
                            onValueChange={(__num) =>
                              setForm({
                                ...form,
                                workLocations: form.workLocations.map((x) =>
                                  x.id === loc.id
                                    ? {
                                        ...x,
                                        pos: x.pos.map((p) =>
                                          p.id === po.id
                                            ? { ...p, poBudget: Math.max(0, __num || 0) }
                                            : p
                                        ),
                                      }
                                    : x
                                ),
                              })
                            }
                            className={`col-span-4 sm:col-span-2 rounded-lg border px-2 py-1.5 font-mono ${inp}`}
                          />
                          <NumberInput
                            aria-label="PO Utilized"
                            min={0}
                            value={po.poUtilized}
                            onValueChange={(__num) =>
                              setForm({
                                ...form,
                                workLocations: form.workLocations.map((x) =>
                                  x.id === loc.id
                                    ? {
                                        ...x,
                                        pos: x.pos.map((p) =>
                                          p.id === po.id
                                            ? { ...p, poUtilized: Math.max(0, __num || 0) }
                                            : p
                                        ),
                                      }
                                    : x
                                ),
                              })
                            }
                            className={`col-span-3 sm:col-span-2 rounded-lg border px-2 py-1.5 font-mono ${inp}`}
                          />
                          <div className="col-span-1 text-right">
                            {loc.pos.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setForm({
                                    ...form,
                                    workLocations: form.workLocations.map((x) =>
                                      x.id === loc.id
                                        ? { ...x, pos: x.pos.filter((p) => p.id !== po.id) }
                                        : x
                                    ),
                                  })
                                }
                                className="text-rose-400 p-1 cursor-pointer"
                                title="Remove PO"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      workLocations: [
                        ...form.workLocations,
                        {
                          id: `loc-${Date.now()}`,
                          label: `Branch #${form.workLocations.length + 1}`,
                          address: '',
                          city: '',
                          state: form.state,
                          pincode: '',
                          isSezLut: false,
                          pos: [
                            {
                              id: `po-${Date.now()}`,
                              poType: 'PO',
                              poNumber: '',
                              poExpiryDate: addMonths(getTodayIso(), 12),
                              poBudget: 15_00_000,
                              poUtilized: 0,
                            },
                          ],
                        },
                      ],
                    })
                  }
                  className="rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 px-3.5 py-2 font-bold text-indigo-400 cursor-pointer"
                >
                  + Add Work Location
                </button>
              </div>
            )}

            {modal.tab === 'insurance' && (
              <div className="space-y-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-inherit">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-fuchsia-400 flex items-center gap-1.5">
                      <HeartPulse className="w-3.5 h-3.5" /> Group Insurance Coverages (Auto-Synced to Associates &amp; CTC)
                    </span>
                    <span className="rounded-lg bg-fuchsia-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-fuchsia-300">
                      Total Employer Cost: {inr(formInsSummary.total)} / mo
                    </span>
                  </div>

                  <div className={`space-y-3 rounded-xl border p-3.5 ${bdr}`}>
                    <div className="space-y-2.5 pb-3 border-b border-inherit">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.insurance.gmcEnabled}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                insurance: { ...form.insurance, gmcEnabled: e.target.checked },
                              })
                            }
                          />
                          Group Medical Cover (GMC)
                        </label>
                        <div className="flex items-center gap-2">
                          <span className={`text-[11px] ${muted}`}>Monthly Premium (₹):</span>
                          <NumberInput
                            min={0}
                            disabled={!form.insurance.gmcEnabled}
                            value={form.insurance.gmcPremium}
                            onValueChange={(__num) =>
                              setForm({
                                ...form,
                                insurance: {
                                  ...form.insurance,
                                  gmcPremium: Math.max(0, __num || 0),
                                },
                              })
                            }
                            className={`w-24 rounded-lg border px-2 py-1 font-mono ${inp} ${
                              !form.insurance.gmcEnabled ? 'opacity-40' : ''
                            }`}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={fieldLabelCls}>GMC Coverage Scope</label>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(['Family Floater', 'Self Only'] as const).map((scope) => {
                              const active = (form.insurance.gmcCoverageType ?? 'Family Floater') === scope;
                              return (
                                <button
                                  key={scope}
                                  type="button"
                                  disabled={!form.insurance.gmcEnabled}
                                  onClick={() => {
                                    const amt = form.insurance.gmcSumInsuredAmount ?? '₹3 Lakh';
                                    setForm({
                                      ...form,
                                      insurance: {
                                        ...form.insurance,
                                        gmcCoverageType: scope,
                                        gmcSumInsured: formatGmcLabel(scope, amt),
                                      },
                                    });
                                  }}
                                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                                    !form.insurance.gmcEnabled
                                      ? 'opacity-40 cursor-not-allowed border border-slate-700'
                                      : active
                                      ? 'bg-fuchsia-600 text-white shadow cursor-pointer'
                                      : `border ${bdr} ${muted} cursor-pointer`
                                  }`}
                                >
                                  {scope}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label className={fieldLabelCls}>GMC Sum Insured Amount</label>
                          <div className="flex gap-1.5">
                            <select
                              disabled={!form.insurance.gmcEnabled}
                              value={
                                customGmcMode
                                  ? 'CUSTOM'
                                  : GMC_AMOUNT_PRESETS.includes(
                                      (form.insurance.gmcSumInsuredAmount ?? '₹3 Lakh') as (typeof GMC_AMOUNT_PRESETS)[number]
                                    )
                                  ? form.insurance.gmcSumInsuredAmount ?? '₹3 Lakh'
                                  : 'CUSTOM'
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                const scope = form.insurance.gmcCoverageType ?? 'Family Floater';
                                if (val === 'CUSTOM') {
                                  setCustomGmcMode(true);
                                } else {
                                  setCustomGmcMode(false);
                                  setForm({
                                    ...form,
                                    insurance: {
                                      ...form.insurance,
                                      gmcSumInsuredAmount: val,
                                      gmcSumInsured: formatGmcLabel(scope, val),
                                    },
                                  });
                                }
                              }}
                              className={`flex-1 rounded-lg border px-2.5 py-1.5 font-mono ${inp} ${
                                !form.insurance.gmcEnabled ? 'opacity-40' : ''
                              }`}
                            >
                              {GMC_AMOUNT_PRESETS.map((amt) => (
                                <option key={amt} value={amt}>
                                  {amt}
                                </option>
                              ))}
                              <option value="CUSTOM">Custom Amount...</option>
                            </select>
                            {customGmcMode && (
                              <input
                                disabled={!form.insurance.gmcEnabled}
                                placeholder="e.g. ₹4 Lakh"
                                value={form.insurance.gmcSumInsuredAmount ?? ''}
                                onChange={(e) => {
                                  const scope = form.insurance.gmcCoverageType ?? 'Family Floater';
                                  setForm({
                                    ...form,
                                    insurance: {
                                      ...form.insurance,
                                      gmcSumInsuredAmount: e.target.value,
                                      gmcSumInsured: formatGmcLabel(scope, e.target.value),
                                    },
                                  });
                                }}
                                className={`w-28 rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      {form.insurance.gmcEnabled && (
                        <div className="rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/20 px-3 py-1.5 text-[11px] text-fuchsia-300">
                          Synced GMC Label: <strong>{form.insurance.gmcSumInsured}</strong>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          ['gpaEnabled', 'gpaPremium', 'Group Personal Accident (GPA) — ₹/mo'],
                          ['wcEnabled', 'wcPremium', 'Employee Compensation (EC, non-ESIC only) — ₹/mo'],
                          ['gtlEnabled', 'gtlPremium', 'Group Term Life (GTL) — ₹/mo'],
                        ] as const
                      ).map(([enKey, prKey, lbl]) => (
                        <label key={enKey} className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 font-semibold">
                            <input
                              type="checkbox"
                              checked={form.insurance[enKey]}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  insurance: { ...form.insurance, [enKey]: e.target.checked },
                                })
                              }
                            />
                            {lbl}
                          </span>
                          <NumberInput
                            min={0}
                            disabled={!form.insurance[enKey]}
                            value={form.insurance[prKey]}
                            onValueChange={(__num) =>
                              setForm({
                                ...form,
                                insurance: {
                                  ...form.insurance,
                                  [prKey]: Math.max(0, __num || 0),
                                },
                              })
                            }
                            className={`w-24 rounded-lg border px-2 py-1 font-mono ${inp} ${
                              !form.insurance[enKey] ? 'opacity-40' : ''
                            }`}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className={sectionHdrCls}>
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" /> Annual Leave Entitlement Policy (Feeds Leave Tracker &amp; F&amp;F EL Encashment)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className={fieldLabelCls}>Policy Basis</label>
                      <select
                        value={form.leavePolicy.mode}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              mode: e.target.value as ClientLeavePolicy['mode'],
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 ${inp}`}
                      >
                        <option>State S&amp;E Act</option>
                        <option>Custom Client Policy</option>
                      </select>
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Casual Leaves (CL / yr)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.casualLeaves}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              casualLeaves: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Sick Leaves (SL / yr)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.sickLeaves}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              sickLeaves: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Earned Leaves (EL / yr)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.earnedLeaves}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              earnedLeaves: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Paternity Leave (PTL Days)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.paternityLeaves ?? 15}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              paternityLeaves: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Maternity Leave (Weeks — Stat. 26w)</label>
                      <NumberInput
                        min={12}
                        max={52}
                        value={form.leavePolicy.maternityWeeks ?? 26}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              maternityWeeks: Math.max(12, Math.min(52, __num || 26)),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Max EL Carry-Forward (Days)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.maxCarryForwardEl ?? 30}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              maxCarryForwardEl: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Max EL Encashment Cap (Days)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.maxEncashmentDays ?? 30}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              maxEncashmentDays: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Max CL / Month (0 = No Cap)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.maxClPerMonth ?? 0}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              maxClPerMonth: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Max Consecutive CL (0 = No Cap)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.maxConsecutiveCl ?? 0}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              maxConsecutiveCl: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Min Notice for EL (Days, 0 = Off)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.minNoticeDaysEl ?? 0}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              minNoticeDaysEl: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>SL Medical Cert After (Days, 0 = Off)</label>
                      <NumberInput
                        min={0}
                        value={form.leavePolicy.slMedicalCertAfterDays ?? 0}
                        onValueChange={(__num) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              slMedicalCertAfterDays: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div className="sm:col-span-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(form.leavePolicy.sandwichRuleEnabled)}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              leavePolicy: {
                                ...form.leavePolicy,
                                sandwichRuleEnabled: e.target.checked,
                              },
                            })
                          }
                        />
                        Enable Sandwich Rule (intervening Week-Offs / Holidays inside a leave span count toward leave days)
                      </label>
                    </div>
                    <div className="sm:col-span-2">
                      <label className={fieldLabelCls}>EL / PL Encashment Timing</label>
                      <select
                        value={form.leavePolicy.encashmentMode ?? 'EXIT_ONLY'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            leavePolicy: {
                              ...form.leavePolicy,
                              encashmentMode: e.target.value as 'EXIT_ONLY' | 'JANUARY_PAYROLL',
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-2 ${inp}`}
                      >
                        <option value="EXIT_ONLY">At Exit Only (F&amp;F Settlement)</option>
                        <option value="JANUARY_PAYROLL">Yearly (January Payroll — Fully Taxable)</option>
                      </select>
                    </div>
                    {(() => {
                      const lww = form.leavePolicy.lwwPolicy ?? createDefaultLwwPolicy(form.state === 'Maharashtra' ? 'MAHARASHTRA_SE' : 'OSH_CODE', 'ADULT');
                      const warnings = getLwwPolicyWarnings(lww);
                      const setLww = (patch: Partial<typeof lww>) =>
                        setForm({
                          ...form,
                          leavePolicy: {
                            ...form.leavePolicy,
                            lwwPolicy: { ...lww, ...patch },
                          },
                        });
                      return (
                        <div className={`sm:col-span-4 rounded-xl border p-3 space-y-2.5 ${bdr}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-cyan-400">
                              LWW Provision Rules (Opt-in per Associate — Strict Sec. 2(y) Buckets)
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {LWW_MONTHLY_PROVISION_PRESETS.map((pr) => (
                                <button
                                  key={pr.pct}
                                  type="button"
                                  onClick={() => setLww({ provisionMode: 'MONTHLY_PCT', monthlyProvisionPct: pr.pct })}
                                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                                    lww.provisionMode === 'MONTHLY_PCT' && lww.monthlyProvisionPct === pr.pct
                                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                                      : `${bdr} ${muted}`
                                  }`}
                                  title={pr.description}
                                >
                                  {pr.pct}%
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                            <div>
                              <label className={fieldLabelCls}>Jurisdiction</label>
                              <select
                                value={lww.jurisdiction}
                                onChange={(e) => {
                                  const j = e.target.value as 'OSH_CODE' | 'MAHARASHTRA_SE';
                                  setLww({ jurisdiction: j, carryForwardCap: j === 'MAHARASHTRA_SE' ? Math.max(45, lww.carryForwardCap) : Math.max(30, lww.carryForwardCap) });
                                }}
                                className={`w-full rounded-lg border px-2 py-1.5 ${inp}`}
                              >
                                <option value="OSH_CODE">OSH Code (Min 30d)</option>
                                <option value="MAHARASHTRA_SE">Maharashtra S&amp;E (Min 45d)</option>
                              </select>
                            </div>
                            <div>
                              <label className={fieldLabelCls}>Wage Base</label>
                              <select
                                value={lww.wageBase}
                                onChange={(e) => setLww({ wageBase: e.target.value as typeof lww.wageBase })}
                                className={`w-full rounded-lg border px-2 py-1.5 ${inp}`}
                              >
                                <option value="CODE_WAGES">CODE_WAGES (Sec 2(y))</option>
                                <option value="BASIC_PLUS_DA">BASIC_PLUS_DA</option>
                                <option value="GROSS">GROSS</option>
                              </select>
                            </div>
                            <div>
                              <label className={fieldLabelCls}>Daily Rate</label>
                              <select
                                value={lww.dailyRateMethod}
                                onChange={(e) => setLww({ dailyRateMethod: e.target.value as typeof lww.dailyRateMethod })}
                                className={`w-full rounded-lg border px-2 py-1.5 ${inp}`}
                              >
                                <option value="DIV_26">DIV_26</option>
                                <option value="DIV_30">DIV_30</option>
                                <option value="ACTUAL_MONTH_DAYS">ACTUAL_MONTH_DAYS</option>
                                <option value="MH_3MONTH_AVG">MH_3MONTH_AVG</option>
                              </select>
                            </div>
                            <div>
                              <label className={fieldLabelCls}>Provision Mode</label>
                              <select
                                value={lww.provisionMode}
                                onChange={(e) => setLww({ provisionMode: e.target.value as typeof lww.provisionMode })}
                                className={`w-full rounded-lg border px-2 py-1.5 ${inp}`}
                              >
                                <option value="MONTHLY_PCT">MONTHLY_PCT</option>
                                <option value="ACTUAL_ONLY">ACTUAL_ONLY</option>
                              </select>
                            </div>
                          </div>
                          {warnings.map((w) => (
                            <div key={w.code} className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-amber-300">
                              ⚠ {w.message}
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}

            {modal.tab === 'holidays' && (
              <div className="space-y-3">
                {modal.editId ? (
                  <ClientHolidayCalendarPanel
                    dark={dark}
                    client={{ id: modal.editId, ...form }}
                  />
                ) : (
                  <div className={`rounded-2xl border border-dashed p-8 text-center text-xs ${bdr} ${muted}`}>
                    Save this new client profile first to upload or manage its site-wise Holiday Calendar.
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-inherit">
              <button
                type="button"
                onClick={() => setModal({ open: false, editId: null, tab: 'basic' })}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
              >
                Save Client 360°
              </button>
            </div>
          </form>
        </Modal>
      )}
      {exitClientModal && (() => {
        const cli = exitClientModal.client;
        const activeAscCount = associates.filter(
          (a) => a.clientId === cli.id && a.status !== 'Exited'
        ).length;
        const pendingClaimsCount = claims.filter(
          (c) => c.clientName === cli.name && (c.status === 'Pending' || c.status === 'Approved')
        ).length;
        const openFnfCount = fnfs.filter(
          (f) => f.clientName === cli.name && f.status !== 'Settled'
        ).length;
        const unpaidInvCount = invoices.filter((inv) => {
          if (inv.clientId !== cli.id) return false;
          const settled = inv.payments.reduce((s, p) => s + p.amount + p.tdsDeducted, 0);
          return inv.totalAmount - settled > 1;
        }).length;
        const hasOpenOps = activeAscCount > 0 || openFnfCount > 0;

        return (
          <Modal
            title={`Client Offboarding / Exit — ${cli.name}`}
            subtitle={`${cli.clientCode ?? 'Client'} • Preserves all historical invoices, compliance packs & audit trail`}
            onClose={() => setExitClientModal(null)}
            dark={dark}
            maxW="max-w-lg"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setClients((prev) =>
                  prev.map((c) =>
                    c.id === cli.id
                      ? {
                          ...c,
                          status: exitClientModal.status,
                          exitDate: exitClientModal.exitDate,
                          exitReason: exitClientModal.exitReason.trim() || 'Contract Concluded',
                        }
                      : c
                  )
                );
                logAudit(
                  activeUser.fullName,
                  `Marked client ${cli.name} (${cli.clientCode ?? cli.id}) as ${exitClientModal.status} (Effective: ${exitClientModal.exitDate})`
                );
                toast(
                  `Client Marked ${exitClientModal.status}`,
                  exitClientModal.status === 'Exited'
                    ? `${cli.name} archived (read-only for historical audits; hidden from new ATS requisitions).`
                    : `${cli.name} placed in Notice Period until ${exitClientModal.exitDate}.`,
                  'warning'
                );
                setExitClientModal(null);
              }}
              className="space-y-3.5 text-xs"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-center">
                <div className={`rounded-xl border p-2 ${bdr}`}>
                  <span className={`block font-sans text-[10px] ${muted}`}>Active Staff</span>
                  <strong className={activeAscCount > 0 ? 'text-amber-300' : 'text-emerald-400'}>{activeAscCount}</strong>
                </div>
                <div className={`rounded-xl border p-2 ${bdr}`}>
                  <span className={`block font-sans text-[10px] ${muted}`}>Open F&amp;F</span>
                  <strong className={openFnfCount > 0 ? 'text-amber-300' : 'text-emerald-400'}>{openFnfCount}</strong>
                </div>
                <div className={`rounded-xl border p-2 ${bdr}`}>
                  <span className={`block font-sans text-[10px] ${muted}`}>Open Claims</span>
                  <strong className={pendingClaimsCount > 0 ? 'text-amber-300' : 'text-emerald-400'}>{pendingClaimsCount}</strong>
                </div>
                <div className={`rounded-xl border p-2 ${bdr}`}>
                  <span className={`block font-sans text-[10px] ${muted}`}>Unpaid Inv.</span>
                  <strong className={unpaidInvCount > 0 ? 'text-amber-300' : 'text-emerald-400'}>{unpaidInvCount}</strong>
                </div>
              </div>

              {exitClientModal.status === 'Exited' && hasOpenOps && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-300">
                  <strong>Pre-Exit Advisory:</strong> {activeAscCount} non-exited associate(s) and {openFnfCount} unsettled F&amp;F case(s) remain. Redeploy or settle them cleanly; historical compliance records remain preserved.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={fieldLabelCls}>Client Status *</label>
                  <select
                    value={exitClientModal.status}
                    onChange={(e) =>
                      setExitClientModal({
                        ...exitClientModal,
                        status: e.target.value as 'Notice Period' | 'Exited',
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                  >
                    <option value="Notice Period">Notice Period (Wind-Down)</option>
                    <option value="Exited">Exited (Read-Only Archive)</option>
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Effective Exit Date *</label>
                  <DatePicker
                    value={exitClientModal.exitDate}
                    onChange={(iso) => setExitClientModal({ ...exitClientModal, exitDate: iso })}
                    dark={dark}
                  />
                </div>
              </div>

              <div>
                <label className={fieldLabelCls}>Offboarding / Exit Reason *</label>
                <textarea
                  required
                  rows={2}
                  placeholder="e.g. MSA tenure completed / Project wrapped up / Mutual termination"
                  value={exitClientModal.exitReason}
                  onChange={(e) => setExitClientModal({ ...exitClientModal, exitReason: e.target.value })}
                  className={`w-full rounded-xl border p-2.5 ${inp}`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setExitClientModal(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-600 hover:bg-amber-500 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  Save {exitClientModal.status}
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
      {deleteClientTarget && (() => {
        const mappedAscCount = associates.filter((a) => a.clientId === deleteClientTarget.id).length;
        return (
          <Modal
            title={`Delete Client — ${deleteClientTarget.name}`}
            subtitle={deleteClientTarget.clientCode ? `Client Code: ${deleteClientTarget.clientCode}` : undefined}
            onClose={() => setDeleteClientTarget(null)}
            dark={dark}
            maxW="max-w-md"
          >
            <div className="space-y-4 text-xs">
              {mappedAscCount > 0 ? (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-300">
                  <strong>Cannot delete:</strong> {mappedAscCount} associate(s) are currently mapped to{' '}
                  <strong>{deleteClientTarget.name}</strong>. Redeploy or remove those associates first.
                </div>
              ) : (
                <p className={muted}>
                  Permanently remove <strong>{deleteClientTarget.name}</strong> ({deleteClientTarget.clientCode ?? 'Client'})?
                  Client codes auto-reset cleanly based on remaining accounts.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteClientTarget(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={mappedAscCount > 0}
                  onClick={() => {
                    const target = deleteClientTarget;
                    setClients((prev) => prev.filter((c) => c.id !== target.id));
                    logAudit(activeUser.fullName, `Deleted client account ${target.name} (${target.clientCode ?? target.id})`);
                    toast('Client Deleted', `Removed ${target.name}.`, 'warning');
                    setDeleteClientTarget(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Confirm Delete
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {rollupModalTab && (
        <ParentRollupAndRateCardsModal
          dark={dark}
          defaultTab={rollupModalTab}
          onClose={() => setRollupModalTab(null)}
        />
      )}

      {bulkClientOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Batch Studio — Import New Clients (CSV)"
          subtitle="Paste CSV rows to onboard multiple Principal Employers with HQ GSTIN, State, Billing Model & initial PO"
          filePrefix="Apxio_Bulk_Clients"
          schema={CLIENT_BULK_SCHEMA}
          exportCurrentRows={filteredClients.map((c) => ({
            name: c.name,
            gstin: c.gstin,
            state: c.state,
            industry: c.industry,
            billingModel: c.billingModel,
            serviceFeeType: c.serviceFeeType,
            markupPercent: c.markupPercent,
            paymentTermsDays: c.paymentTermsDays,
            tdsSection: c.tdsSection,
            contactName: c.contactName,
            contactEmail: c.contactEmail,
            siteLabel: c.workLocations[0]?.label ?? '',
            poNumber: c.workLocations[0]?.pos[0]?.poNumber ?? '',
          }))}
          allowUpsertModes={false}
          sampleRows={[
            {
              name: 'Acme Technologies Pvt Ltd',
              industry: 'IT Services',
              gstin: '29AAACA1234B1Z5',
              state: 'Karnataka',
              billingModel: 'Centralized HQ',
              markupPercent: 8.5,
              contactName: 'Ramesh Rao',
              contactEmail: 'ramesh@acmetech.example',
              siteLabel: 'Bengaluru HQ',
              poNumber: 'PO-ACME-2026-01',
            },
          ]}
          onEvaluateRow={(row) => {
            const name = (row.values.name ?? '').trim();
            const gstin = (row.values.gstin ?? '').trim().toUpperCase();
            const st = (row.values.state ?? '').trim();
            const notes: string[] = [];
            if (!name) notes.push('Missing Client Name');
            if (!gstin || !validateGstin(gstin).valid) notes.push('Invalid 15-char GSTIN');
            if (!STATES.includes(st as IndianState)) notes.push('Invalid Indian State');
            if (clients.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
              notes.push('Client already exists');
            }
            return {
              rowNumber: row.rowNumber,
              action: notes.length > 0 ? 'skip' : 'create',
              status: notes.length > 0 ? 'blocked' : 'valid',
              primaryLabel: name || 'Unnamed Client',
              secondaryLabel: `${gstin || 'No GSTIN'} • ${st || 'No State'}`,
              changedFields: ['New Client Account'],
              notes,
            };
          }}
          onCommit={(rows) => {
            const today = getTodayIso();
            const toAdd: ClientAccount[] = [];
            rows.forEach((row, idx) => {
              const name = (row.values.name ?? '').trim();
              const gstin = (row.values.gstin ?? '').trim().toUpperCase();
              const st = (row.values.state ?? '').trim() as IndianState;
              if (!name || !validateGstin(gstin).valid || !STATES.includes(st)) return;
              if (clients.some((c) => c.name.toLowerCase() === name.toLowerCase())) return;
              const bm =
                (row.values.billingModel ?? '').toLowerCase().includes('site')
                  ? 'Site-Wise Billing'
                  : 'Centralized HQ';
              const markup = Math.max(0, Number(row.values.markupPercent) || 8.5);
              const base = createEmptyClientForm();
              toAdd.push({
                ...base,
                id: `cli-bulk-${Date.now()}-${idx}`,
                name,
                industry: (row.values.industry ?? '').trim() || 'Enterprise Staffing',
                gstin,
                panNumber: gstin.slice(2, 12),
                state: st,
                billingModel: bm,
                markupPercent: markup,
                contactName: (row.values.contactName ?? '').trim() || 'Accounts SPOC',
                contactEmail: (row.values.contactEmail ?? '').trim() || 'ap@client.example',
                workLocations: [
                  {
                    id: `loc-bulk-${Date.now()}-${idx}`,
                    label: (row.values.siteLabel ?? '').trim() || `${st} Primary Hub`,
                    address: `${st} Corporate Office`,
                    city: st,
                    state: st,
                    pincode: '400001',
                    isSezLut: false,
                    pos: [
                      {
                        id: `po-bulk-${Date.now()}-${idx}`,
                        poType: 'PO',
                        poNumber: (row.values.poNumber ?? '').trim() || `PO-${Date.now().toString().slice(-4)}-${idx + 1}`,
                        poExpiryDate: addMonths(today, 12),
                        poBudget: 25_00_000,
                        poUtilized: 0,
                      },
                    ],
                  },
                ],
              });
            });
            if (toAdd.length > 0) {
              setClients((prev) => [...toAdd, ...prev]);
              logAudit(activeUser.fullName, `Bulk imported ${toAdd.length} new client account(s) via Batch Studio`);
              toast('Clients Imported', `Onboarded ${toAdd.length} new client account(s).`);
            }
            setBulkClientOpen(false);
          }}
          onClose={() => setBulkClientOpen(false)}
        />
      )}
    </>
  );
};
