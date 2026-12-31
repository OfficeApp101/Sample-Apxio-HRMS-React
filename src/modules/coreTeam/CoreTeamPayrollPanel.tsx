import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Layers,
  Printer,
  SlidersHorizontal,
  Search,
  ShieldAlert,
  TrendingUp,
  Unlock,
  Wallet,
} from 'lucide-react';
import type {
  Associate,
  CycleAssociateOverride,
} from '../../types/hrms.types';
import { getCycleMeta, getFinancialYearLabel, getPreviousCycle, getTodayIso } from '../../config/statutory.config';
import {
  buildInternalSalaryJvCsv,
  computeInternalSalaryJvByDepartment,
} from '../../engine/internalAndConsultant.engine';
import {
  buildBankNeftCsv,
  buildEpfoEcrV2,
  buildEsicPortalCsv,
  buildLwfFormA1Csv,
  buildStatePtCsv,
  buildTds24QCsv,
} from '../../engine/exporters.engine';
import { computePayroll, evaluatePrePayrollExceptions } from '../../engine/payroll.engine';
import {
  buildNetPayReviewSheet,
  buildNetPaySheetCsv,
  buildNetPaySheetPrintHtml,
} from '../../engine/netPaySheet.engine';
import { buildBrandedPayslipHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { downloadFile, inr } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import {
  useInternalStaff,
  type InternalSalaryAdvance,
} from '../../services/internalStaff.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { NumberInput } from '../../components/ui/NumberInput';
import { StatusPill } from '../../components/ui/StatusPill';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { buildInternalEmployerClient, resolveCoreCycleMember } from './coreTeamHelpers';
import { useCoreTeamCycleContext } from './useCoreTeamCycleContext';
import { CoreTeamAttendanceLeavesPanel } from './CoreTeamOpsPanels';
import { DailyAttendancePanel } from '../../components/ui/DailyAttendancePanel';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { LeaveWithWagesPanel } from '../payroll/LeaveWithWagesPanel';
import { TaxYtdPanel } from '../payroll/TaxYtdPanel';
import { ArrearsCalculatorModal } from '../payroll/ArrearsCalculatorModal';
import { BulkArrearsModal } from '../../components/shared/BulkArrearsModal';
import { PayslipPublishControlModal } from '../../components/shared/PayslipPublishControlModal';
import { usePayslipPublishStore } from '../../services/payslipPublish.store';
import { SplitCycleModal } from '../payroll/SplitCycleModal';
import { BulkDispatchModal } from '../payroll/BulkDispatchModal';
import { AccountingJvAndPnlModal } from '../payroll/AccountingJvAndPnlModal';

interface CoreTeamPayrollPanelProps {
  dark: boolean;
  canApprove: boolean;
  /** Optional right-side scope switcher rendered cleanly in the page header */
  headerSlot?: React.ReactNode;
}

export const CoreTeamPayrollPanel: React.FC<CoreTeamPayrollPanelProps> = ({
  dark,
  canApprove,
  headerSlot,
}) => {
  const { activeCycle, agencyProfile, minWagesConfig, activeUser, logAudit, toast } = useWorkspace();
  const {
    staff,
    leavesMap,
    cycleOverrides,
    cycleStatusMap,
    advances,
    fnfs,
    updateBundle,
  } = useInternalStaff();
  const {
    resolvedMembers,
    payrollRows,
    fnfLwdMap,
    monthlyTotals,
  } = useCoreTeamCycleContext();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const cycleDays = getCycleMeta(activeCycle).daysInMonth;
  const cycleStatus = cycleStatusMap[activeCycle] ?? 'Draft';
  const isLocked = cycleStatus === 'Locked';
  const internalClient = useMemo(() => buildInternalEmployerClient(agencyProfile), [agencyProfile]);

  const [subTab, setSubTab] = useState<
    'register' | 'attendance' | 'leaves' | 'formxx' | 'tax' | 'advances' | 'variance'
  >('register');
  const [dailyMemberId, setDailyMemberId] = useState<string>(() => resolvedMembers[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState<'all' | 'regular' | 'supplementary'>('all');
  const [selRowIds, setSelRowIds] = useState<string[]>([]);
  const [overrideTargetId, setOverrideTargetId] = useState<string | null>(null);
  const [holdModalMemberId, setHoldModalMemberId] = useState<string | null>(null);
  const [holdReasonInput, setHoldReasonInput] = useState('Pending HR / Attendance Verification');
  const [exceptionOpen, setExceptionOpen] = useState(false);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [jvModalOpen, setJvModalOpen] = useState(false);
  const [arrearsOpen, setArrearsOpen] = useState(false);
  const [bulkArrearsOpen, setBulkArrearsOpen] = useState(false);
  const [publishCtrlOpen, setPublishCtrlOpen] = useState(false);
  const { publishState } = usePayslipPublishStore();
  const [splitOpen, setSplitOpen] = useState(false);

  const patchCoreCycleOverride = (
    memberId: string,
    patch: Partial<CycleAssociateOverride>
  ): void => {
    if (isLocked) {
      toast('Cycle Locked', `Core Team payroll for ${activeCycle} is locked. Unlock first.`, 'warning');
      return;
    }
    updateBundle((prev) => ({
      ...prev,
      cycleOverrides: {
        ...prev.cycleOverrides,
        [activeCycle]: {
          ...(prev.cycleOverrides[activeCycle] ?? {}),
          [memberId]: {
            ...(prev.cycleOverrides[activeCycle]?.[memberId] ?? {}),
            ...patch,
          },
        },
      },
    }));
  };

  const exceptionReport = useMemo(
    () =>
      evaluatePrePayrollExceptions({
        payrollRows,
        associates: resolvedMembers,
        fnfs,
        cycle: activeCycle,
      }),
    [payrollRows, resolvedMembers, fnfs, activeCycle]
  );
  const [ovDraft, setOvDraft] = useState<CycleAssociateOverride>({});
  const [advModalOpen, setAdvModalOpen] = useState(false);
  const [advForm, setAdvForm] = useState({
    staffId: staff[0]?.id ?? '',
    type: 'Salary Advance' as InternalSalaryAdvance['type'],
    principalAmount: 10_000,
    monthlyEmi: 5_000,
    reason: '',
  });

  const jvSummary = useMemo(
    () => computeInternalSalaryJvByDepartment(payrollRows, resolvedMembers, activeCycle),
    [payrollRows, resolvedMembers, activeCycle]
  );

  const totals = {
    gross: monthlyTotals.totalGross,
    net: monthlyTotals.totalNet,
    ctc: monthlyTotals.totalCtc,
    tds: monthlyTotals.totalTds,
    epf: monthlyTotals.totalEpf,
  };

  const openOverrideEditor = (member: Associate) => {
    if (isLocked) {
      toast('Cycle Locked', `Core Team payroll for ${activeCycle} is locked. Unlock first (Super Admin / HR Head).`, 'warning');
      return;
    }
    const existing = cycleOverrides[activeCycle]?.[member.id] ?? {};
    setOvDraft({
      payableDays: existing.payableDays ?? cycleDays,
      overtimeHours: existing.overtimeHours ?? 0,
      arrearsAmount: existing.arrearsAmount ?? 0,
      arrearsReason: existing.arrearsReason ?? '',
      variableIncentive: existing.variableIncentive ?? 0,
      variableIncentiveLabel: existing.variableIncentiveLabel ?? 'Performance Bonus',
      adhocRecovery: existing.adhocRecovery ?? 0,
      adhocRecoveryReason: existing.adhocRecoveryReason ?? '',
      salaryHold: existing.salaryHold ?? member.salaryHold ?? false,
      salaryHoldReason: existing.salaryHoldReason ?? member.salaryHoldReason ?? '',
      supplementaryBatch: existing.supplementaryBatch ?? false,
    });
    setOverrideTargetId(member.id);
  };

  const patchCycleOverride = (memberId: string, patch: Partial<CycleAssociateOverride>) => {
    updateBundle((prev) => {
      const currentOv = prev.cycleOverrides[activeCycle]?.[memberId] ?? {};
      return {
        ...prev,
        cycleOverrides: {
          ...prev.cycleOverrides,
          [activeCycle]: {
            ...(prev.cycleOverrides[activeCycle] ?? {}),
            [memberId]: { ...currentOv, ...patch },
          },
        },
      };
    });
  };

  const saveOverride = () => {
    if (!overrideTargetId) return;
    updateBundle((prev) => ({
      ...prev,
      cycleOverrides: {
        ...prev.cycleOverrides,
        [activeCycle]: {
          ...(prev.cycleOverrides[activeCycle] ?? {}),
          [overrideTargetId]: { ...ovDraft },
        },
      },
    }));
    const target = staff.find((s) => s.id === overrideTargetId);
    logAudit(activeUser.fullName, `Updated Core Team payroll override for ${target?.fullName ?? overrideTargetId} (${activeCycle})`);
    toast('Override Saved', `Cycle inputs updated for ${target?.fullName ?? 'member'}.`);
    setOverrideTargetId(null);
  };

  const toggleLock = () => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can lock/unlock Core Team payroll.', 'warning');
      return;
    }
    const nextStatus = isLocked ? 'Draft' : 'Locked';
    updateBundle((prev) => ({
      ...prev,
      cycleStatusMap: {
        ...prev.cycleStatusMap,
        [activeCycle]: nextStatus,
      },
    }));
    logAudit(
      `${activeUser.fullName} (${activeUser.role})`,
      `${nextStatus === 'Locked' ? 'Locked' : 'Unlocked'} Core Team Payroll for ${activeCycle}`
    );
    toast(
      nextStatus === 'Locked' ? 'Core Payroll Locked' : 'Core Payroll Unlocked',
      `${activeCycle} status set to ${nextStatus} by ${activeUser.fullName}.`
    );
  };

  const createAdvance = () => {
    const member = staff.find((s) => s.id === advForm.staffId);
    if (!member || advForm.principalAmount <= 0 || advForm.monthlyEmi <= 0) {
      toast('Invalid Advance', 'Select a member and enter valid Principal & EMI amounts.', 'warning');
      return;
    }
    const autoApproved = canApprove;
    const rec: InternalSalaryAdvance = {
      id: mintId('cadv'),
      associateId: member.id,
      empCode: member.empCode,
      associateName: member.fullName,
      clientName: member.department || 'Core Team',
      type: advForm.type,
      issueDate: getTodayIso(),
      principalAmount: Math.round(advForm.principalAmount),
      monthlyEmi: Math.round(advForm.monthlyEmi),
      recoveredAmount: 0,
      reason: advForm.reason.trim() || 'Internal staff advance',
      status: 'Active',
      approvalStatus: autoApproved ? 'Approved' : 'Pending',
      requestedBy: activeUser.fullName,
      ...(autoApproved
        ? { approvedBy: `${activeUser.fullName} (${activeUser.role})`, approvedOn: getTodayIso() }
        : {}),
    };
    updateBundle((prev) => ({ ...prev, advances: [rec, ...prev.advances] }));
    logAudit(activeUser.fullName, `Created Core Team ${rec.type} (${inr(rec.principalAmount)}) for ${member.fullName}`);
    toast(
      autoApproved ? 'Advance Approved & Active' : 'Advance Queued for Approval',
      autoApproved ? 'EMI deduction is active in current cycle.' : 'Awaiting Super Admin / HR Head approval.'
    );
    setAdvModalOpen(false);
  };

  const decideAdvance = (id: string, status: 'Approved' | 'Rejected') => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can approve Core Team advances.', 'warning');
      return;
    }
    updateBundle((prev) => ({
      ...prev,
      advances: prev.advances.map((a) =>
        a.id === id
          ? {
              ...a,
              approvalStatus: status,
              status: status === 'Rejected' ? 'Settled' : 'Active',
              approvedBy: `${activeUser.fullName} (${activeUser.role})`,
              approvedOn: getTodayIso(),
            }
          : a
      ),
    }));
    logAudit(`${activeUser.fullName} (${activeUser.role})`, `${status} Core Team salary advance ${id}`);
    toast(`Advance ${status}`, `Decision recorded by ${activeUser.role}.`);
  };

  const postAdvanceEmi = (adv: InternalSalaryAdvance) => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can post EMI recoveries.', 'warning');
      return;
    }
    const remaining = Math.max(0, adv.principalAmount - adv.recoveredAmount);
    const step = Math.min(remaining, adv.monthlyEmi);
    if (step <= 0) return;
    const nextRec = adv.recoveredAmount + step;
    updateBundle((prev) => ({
      ...prev,
      advances: prev.advances.map((a) =>
        a.id === adv.id
          ? {
              ...a,
              recoveredAmount: nextRec,
              status: nextRec >= a.principalAmount ? 'Settled' : 'Active',
            }
          : a
      ),
    }));
    logAudit(activeUser.fullName, `Posted Core Team EMI ${inr(step)} for ${adv.associateName}`);
    toast('EMI Posted', `${inr(step)} marked recovered for ${adv.associateName}.`);
  };

  const handleNetPaySheet = (mode: 'csv' | 'print') => {
    const sheet = buildNetPayReviewSheet({
      invoiceId: `CORE-${activeCycle.replace(/\s+/g, '-')}`,
      invoiceNo: `CORE-NP-${activeCycle.replace(/\s+/g, '-')}`,
      client: internalClient,
      cycle: activeCycle,
      payrollRows,
      associates: resolvedMembers,
      includeSetupFees: false,
      gstType: 'CGST+SGST',
      gstRate: 0,
      generatedBy: activeUser.fullName,
      agency: agencyProfile,
    });
    if (mode === 'csv') {
      const { filename, content } = buildNetPaySheetCsv(sheet, false);
      downloadFile(`CoreTeam_${filename}`, content, 'text/csv;charset=utf-8;');
      toast('Net Pay Sheet Exported', `CoreTeam_${filename} downloaded.`);
    } else {
      openBrandedPrintWindow(buildNetPaySheetPrintHtml(sheet, agencyProfile, false));
    }
  };

  const exportPack = (kind: 'neft' | 'jv') => {
    if (kind === 'jv') {
      const jvCsv = buildInternalSalaryJvCsv(jvSummary);
      downloadFile(jvCsv.filename, jvCsv.content, 'text/csv;charset=utf-8;');
      toast('Internal JV Exported', 'Department-wise balanced Salary JV downloaded.');
      return;
    }
    const res = buildBankNeftCsv(payrollRows, resolvedMembers, activeCycle, 'all');
    downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
    toast('Core Team Bank NEFT Exported', `${res.rowCount} rows exported (${res.skippedHoldCount} on hold skipped).`);
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payrollRows.filter((r) => {
      if (batchFilter === 'regular' && r.supplementaryBatch) return false;
      if (batchFilter === 'supplementary' && !r.supplementaryBatch) return false;
      if (!q) return true;
      const m = resolvedMembers.find((s) => s.id === r.associateId);
      return `${r.fullName} ${r.empCode} ${r.state} ${m?.department || ''}`.toLowerCase().includes(q);
    });
  }, [payrollRows, resolvedMembers, search, batchFilter]);

  return (
    <div className="space-y-4">
      {/* Row 1: Standardized Page Header (Title + Highlights on Left, Scope Switcher on Right) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Statutory Payroll Engine — Core Team</h1>
          <PageInfoPopover
            dark={dark}
            summary={`${activeCycle} (${getFinancialYearLabel(activeCycle)} • ${cycleDays}d • Internal Staff Only)`}
            items={[
              'Uses identical 2026 Indian statutory math (Code on Wages 50% rule, EPF, ESIC, PT, LWF, TDS) with zero client billing/markup',
              'Locking Core Team payroll freezes cycle overrides and prepares Bank NEFT & Dept Salary JV exports',
              'Manage Statutory Register, Attendance & Leaves, Tax & YTD, and Advances & Staff Loans from one unified view',
            ]}
          />
        </div>
        {headerSlot}
      </div>

      {/* Row 2: Unified Action Toolbar — Exact 1-to-1 Parity with Associate Payroll Engine */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setExceptionOpen(true)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
            exceptionReport.blockers.length > 0
              ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
              : exceptionReport.warnings.length > 0
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" /> Exception Gate ({exceptionReport.blockers.length}B / {exceptionReport.warnings.length}W)
        </button>
        <ActionMenu
          label="Payroll Tools"
          icon={<SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />}
          dark={dark}
          items={[
            {
              label: 'Bulk Dispatch (Payslips)',
              subtitle: 'Email / WhatsApp payslip dispatch for Core Team',
              icon: <Printer className="w-3.5 h-3.5 text-indigo-400" />,
              onClick: () => setDispatchOpen(true),
            },
            {
              label: 'JV & Tally',
              subtitle: 'Department-wise internal salary Journal Voucher',
              icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
              onClick: () => setJvModalOpen(true),
            },
            {
              label: 'Retro Arrears & VDA',
              subtitle: 'Backdated salary revisions & arrears calculator',
              icon: <Layers className="w-3.5 h-3.5 text-cyan-400" />,
              onClick: () => setArrearsOpen(true),
            },
            {
              label: 'Bulk Arrears Provision',
              subtitle: 'Flat / % or Excel paste arrears for Core Team staff',
              icon: <Plus className="w-3.5 h-3.5 text-emerald-400" />,
              onClick: () => {
                if (isLocked && activeUser.role !== 'Super Admin') {
                  toast('Core Cycle Locked', `${activeCycle} Core Team payroll is locked. Only Super Admin can apply bulk arrears.`, 'warning');
                  return;
                }
                setBulkArrearsOpen(true);
              },
            },
            {
              label: 'Split-Cycle Calculator',
              subtitle: 'Mid-month proration & split-cycle wage simulator',
              icon: <SlidersHorizontal className="w-3.5 h-3.5 text-violet-400" />,
              onClick: () => setSplitOpen(true),
            },
          ]}
        />
        <ActionMenu
          label="Statutory & NEFT Exports"
          icon={<Download className="w-3.5 h-3.5 text-cyan-400" />}
          dark={dark}
          items={[
            {
              label: 'Bank NEFT — Batch 1 Regular (.csv)',
              subtitle: 'Full Bank A/C upload sheet for regular Core Team payout',
              icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
              onClick: () => {
                const res = buildBankNeftCsv(payrollRows, resolvedMembers, activeCycle, 'regular');
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team Batch 1 NEFT Exported', `${res.rowCount} rows exported.`);
              },
            },
            {
              label: `Bank NEFT — Batch 2 Supplementary (${payrollRows.filter((r) => r.supplementaryBatch).length})`,
              subtitle: 'Late-approved overrides & released holds',
              icon: <Layers className="w-3.5 h-3.5 text-indigo-400" />,
              onClick: () => {
                const res = buildBankNeftCsv(payrollRows, resolvedMembers, activeCycle, 'supplementary');
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team Batch 2 NEFT Exported', `${res.rowCount} supplementary rows exported.`);
              },
            },
            {
              label: 'Net Pay Sheet PDF (Print)',
              subtitle: 'Branded Core Team payroll summary PDF',
              icon: <Printer className="w-3.5 h-3.5 text-indigo-400" />,
              onClick: () => handleNetPaySheet('print'),
            },
            {
              label: 'Net Pay Sheet (.csv)',
              subtitle: 'Complete earnings, statutory deductions & net pay sheet',
              icon: <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-300" />,
              onClick: () => handleNetPaySheet('csv'),
            },
            {
              label: 'Department Salary JV (.csv)',
              subtitle: 'Department-wise balanced internal journal voucher',
              icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
              onClick: () => exportPack('jv'),
            },
            {
              label: 'EPFO ECR v2.0 (.txt)',
              subtitle: 'Strict 11-column #~# Unified Portal upload',
              icon: <Download className="w-3.5 h-3.5 text-cyan-400" />,
              onClick: () => {
                const res = buildEpfoEcrV2(payrollRows, resolvedMembers, activeCycle);
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team EPFO ECR v2 Exported', `${res.rowCount} rows exported.`);
              },
            },
            {
              label: 'ESIC 6-Column Return (.csv)',
              subtitle: 'Monthly IP contribution & zero-day codes',
              icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
              onClick: () => {
                const res = buildEsicPortalCsv(payrollRows, resolvedMembers, activeCycle, fnfLwdMap);
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team ESIC CSV Exported', `${res.rowCount} rows exported.`);
              },
            },
            {
              label: 'State Professional Tax (.csv)',
              subtitle: 'Pan-India PT & MH PTRC Form IIIB register',
              icon: <Download className="w-3.5 h-3.5 text-amber-400" />,
              onClick: () => {
                const res = buildStatePtCsv(payrollRows, resolvedMembers, activeCycle);
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team State PT Exported', `${res.rowCount} rows exported.`);
              },
            },
            {
              label: 'LWF Form A-1 (.csv)',
              subtitle: 'State-wise Labour Welfare Fund register',
              icon: <Download className="w-3.5 h-3.5 text-cyan-300" />,
              onClick: () => {
                const res = buildLwfFormA1Csv(payrollRows, activeCycle);
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team LWF Form A1 Exported', `${res.rowCount} rows exported.`);
              },
            },
            {
              label: 'TRACES TDS Form 24Q (.csv)',
              subtitle: 'Section 192 / 115BAC monthly deduction sheet',
              icon: <Download className="w-3.5 h-3.5 text-fuchsia-400" />,
              onClick: () => {
                const res = buildTds24QCsv(payrollRows, resolvedMembers, activeCycle);
                downloadFile(`CoreTeam_${res.filename}`, res.content, res.mimeType);
                toast('Core Team TDS 24Q Exported', `${res.rowCount} rows exported.`);
              },
            },
          ]}
        />
        <button
          type="button"
          onClick={() => exportPack('neft')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer ml-auto"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" /> Bank NEFT (.csv)
        </button>
      </div>

      {/* Row 3: Global Cycle Control Strip (Matches Associate Payroll Engine) */}
      <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-extrabold text-indigo-400">
            Core Team Cycle Control ({activeCycle}):
          </span>
          <StatusPill status={cycleStatus} />
          <span className={muted}>• {payrollRows.length} Active Staff • {cycleDays} Calendar Days</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleLock}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer ${
              !canApprove
                ? 'bg-slate-600/70'
                : isLocked
                ? 'bg-amber-600 hover:bg-amber-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {isLocked ? 'Unlock Cycle (Last Resort)' : 'Lock Core Cycle'}
          </button>
          <button
            type="button"
            onClick={() => setPublishCtrlOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 hover:bg-rose-500/25 px-3 py-1.5 text-xs font-bold text-rose-200 cursor-pointer"
            title="Strict Payslip Publishing Control (Auto on Lock vs Manual Publish with hard confirmation)"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            Payslip Publish ({publishState.mode === 'auto_on_lock' ? 'Auto on Lock' : 'Manual'})
          </button>
        </div>
      </div>

      {/* Row 4: 4 Standardized Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label="Total Earned Gross"
          value={inr(totals.gross)}
          sub={`${payrollRows.length} Core Team staff (${cycleDays}d)`}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Net NEFT Payable"
          value={inr(totals.net)}
          sub={`Advances EMI: -${inr(payrollRows.reduce((s, r) => s + r.advanceRecovery, 0))}`}
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="EPF + EDLI + TDS"
          value={inr(totals.epf + totals.tds)}
          sub={`EPF/EDLI ${inr(totals.epf)} • TDS ${inr(totals.tds)}`}
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Total Employer CTC"
          value={inr(totals.ctc)}
          sub="100% Internal Operating Cost"
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Row 5: Segmented Sub-Tab Bar (Matches Associate Payroll Engine Tabs) */}
      <div
        className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1 rounded-2xl border p-1 ${
          dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        {(
          [
            ['register', 'Statutory Register'],
            ['attendance', 'Attendance & Daily Grid'],
            ['leaves', 'Leave Tracker'],
            ['formxx', 'Earned Leave Register (Form XX)'],
            ['tax', 'Tax & YTD'],
            ['advances', `Advances (${advances.length})`],
            ['variance', 'MoM Variance'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              subTab === k ? 'bg-indigo-600 text-white shadow-sm' : `${muted} hover:text-indigo-400`
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: STATUTORY REGISTER */}
      {subTab === 'register' && (
        <div className="space-y-3">
          <div className={`flex flex-wrap items-center gap-2.5 rounded-2xl border p-3 ${card}`}>
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Name / APX ID / Dept / State..."
                className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
              />
            </div>
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value as 'all' | 'regular' | 'supplementary')}
              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
            >
              <option value="all">All Batches</option>
              <option value="regular">Batch 1 — Regular</option>
              <option value="supplementary">Batch 2 — Supplementary</option>
            </select>
            <span className={`text-[11px] ml-auto ${muted}`}>
              {selRowIds.length > 0 ? `${selRowIds.length} selected • ` : ''}
              Showing {filteredRows.length} of {payrollRows.length} staff
            </span>
          </div>

          <div className={`rounded-2xl border overflow-x-auto ${card}`}>
            <table className="w-full text-left text-xs">
              <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-3.5 pr-1 py-3.5 w-8">
                    <input
                      type="checkbox"
                      checked={filteredRows.length > 0 && filteredRows.every((r) => selRowIds.includes(r.associateId))}
                      onChange={(e) => setSelRowIds(e.target.checked ? filteredRows.map((r) => r.associateId) : [])}
                    />
                  </th>
                  <th className="p-3.5">Core Member &amp; Guardrails</th>
                  <th className="p-3.5">Pay Days</th>
                  <th className="p-3.5 text-right">Earned Gross</th>
                  <th className="p-3.5 text-right">EPF / ESIC</th>
                  <th className="p-3.5 text-right">PT + TDS + Rec</th>
                  <th className="p-3.5 text-right">Net NEFT Pay</th>
                  <th className="p-3.5 text-right">Employer CTC</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {filteredRows.map((r) => {
                  const member = resolvedMembers.find((s) => s.id === r.associateId);
                  if (!member) return null;
                  const ptTdsRec = r.professionalTax + r.lwfEmployee + r.tdsEstimated + r.advanceRecovery + r.adhocRecovery;
                  return (
                    <tr key={r.associateId} className={`hover:bg-indigo-500/5 ${r.salaryHold ? 'bg-rose-500/5' : ''}`}>
                      <td className="pl-3.5 pr-1 py-3.5">
                        <input
                          type="checkbox"
                          checked={selRowIds.includes(r.associateId)}
                          onChange={(e) =>
                            setSelRowIds((p) => (e.target.checked ? [...p, r.associateId] : p.filter((x) => x !== r.associateId)))
                          }
                        />
                      </td>
                      <td className="p-3.5">
                        <div className="font-bold flex flex-wrap items-center gap-1.5">
                          <span>{r.fullName}</span>
                          {r.salaryHold && (
                            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">HOLD</span>
                          )}
                          {r.supplementaryBatch && (
                            <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-400">BATCH 2</span>
                          )}
                          {r.belowMinWage && (
                            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">Basic &lt; MW</span>
                          )}
                          {r.below50PctBasic && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">&lt;51% CTC</span>
                          )}
                        </div>
                        <div className={`text-[10px] font-mono mt-0.5 ${muted}`}>
                          {r.empCode} • {member.department || 'Core'} ({r.state})
                        </div>
                      </td>
                      <td className="p-3.5 font-mono text-cyan-400 font-bold">{r.payableDays}/{r.totalDays}d</td>
                      <td className="p-3.5 text-right font-mono font-bold">{inr(r.earnedGross)}</td>
                      <td className="p-3.5 text-right font-mono">
                        <div>{inr(r.epfEmployee + (r.vpfEmployee ?? 0))} / {inr(r.esicEmployee)}</div>
                        <div className={`text-[10px] ${muted}`}>PF {inr(r.pfWage)}</div>
                      </td>
                      <td className="p-3.5 text-right font-mono">
                        <div>{inr(ptTdsRec)}</div>
                        <div className={`text-[10px] ${muted}`}>
                          PT {inr(r.professionalTax)} • TDS {inr(r.tdsEstimated)}
                          {r.advanceRecovery > 0 ? ` • EMI ${inr(r.advanceRecovery)}` : ''}
                        </div>
                      </td>
                      <td className="p-3.5 text-right font-mono font-extrabold text-emerald-400">{inr(r.netTakeHome)}</td>
                      <td className="p-3.5 text-right font-mono text-indigo-400">{inr(r.totalEmployerCTC)}</td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => {
                              if (r.salaryHold) {
                                patchCycleOverride(member.id, { salaryHold: false, salaryHoldReason: '' });
                                logAudit(activeUser.fullName, `Released Core Team salary hold for ${member.fullName} (${activeCycle})`);
                                toast('Salary Released', `${member.fullName} re-included in Core Team Bank NEFT.`);
                              } else {
                                setHoldReasonInput('Pending HR / Attendance Verification');
                                setHoldModalMemberId(member.id);
                              }
                            }}
                            title={r.salaryHold ? 'Release Hold' : 'Hold Salary'}
                            className={`rounded-lg p-1.5 ${
                              isLocked
                                ? 'opacity-40 cursor-not-allowed border border-slate-700'
                                : r.salaryHold
                                ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 cursor-pointer'
                                : 'bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 cursor-pointer'
                            }`}
                          >
                            {r.salaryHold ? (
                              <PlayCircle className="w-3.5 h-3.5" />
                            ) : (
                              <PauseCircle className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => openOverrideEditor(member)}
                            title="Edit cycle overrides (Days, OT, Arrears, Incentive, Hold)"
                            className={`inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold ${
                              isLocked
                                ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                : 'bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25 cursor-pointer'
                            }`}
                          >
                            <SlidersHorizontal className="w-3 h-3" /> Adj
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const html = buildBrandedPayslipHtml({
                                associate: member,
                                payroll: r,
                                cycle: activeCycle,
                                leavesMap,
                                clients: [internalClient],
                                agency: agencyProfile,
                              });
                              openBrandedPrintWindow(html);
                            }}
                            className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                          >
                            Slip
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className={`p-8 text-center ${muted}`}>
                      No active Core Team members match the current search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: ATTENDANCE & DAILY GRID (EXACT ASSOCIATE INTERACTIVE CALENDAR) */}
      {subTab === 'attendance' && (() => {
        const activeDailyMember =
          resolvedMembers.find((m) => m.id === dailyMemberId) ?? resolvedMembers[0] ?? null;
        if (!activeDailyMember) {
          return (
            <div className={`rounded-2xl border p-8 text-center text-xs ${card} ${muted}`}>
              No confirmed Core Team members available for Daily Attendance Grid.
            </div>
          );
        }
        return (
          <div className="space-y-3">
            <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-2 ${card}`}>
              <span className={`text-xs font-bold ${muted}`}>Select Core Team Member for Interactive Daily Calendar:</span>
              <SearchableSelect
                ariaLabel="Select Core Team Member"
                value={activeDailyMember.id}
                onChange={setDailyMemberId}
                dark={dark}
                searchPlaceholder="Search APX ID, name or department..."
                className="w-full sm:w-80"
                options={resolvedMembers.map((m) => ({
                  value: m.id,
                  label: `${m.fullName} (${m.empCode})`,
                  sublabel: `${m.department || 'Core'} • ${m.state}`,
                  badge: m.status,
                }))}
              />
            </div>
            <DailyAttendancePanel
              dark={dark}
              mode="agency"
              associate={activeDailyMember}
              cycle={activeCycle}
              fnfLwd={fnfLwdMap.get(activeDailyMember.id)}
              locked={isLocked}
              onSyncToPayroll={(patch) =>
                patchCoreCycleOverride(activeDailyMember.id, {
                  payableDays: patch.payableDays,
                  overtimeHours: patch.overtimeHours,
                  ...(patch.variableIncentive !== undefined
                    ? {
                        variableIncentive: patch.variableIncentive,
                        variableIncentiveLabel: patch.variableIncentiveLabel,
                      }
                    : {}),
                })
              }
            />
          </div>
        );
      })()}

      {/* SUB-TAB 3: LEAVE TRACKER */}
      {subTab === 'leaves' && (
        <CoreTeamAttendanceLeavesPanel dark={dark} canApprove={canApprove} view="leaves" />
      )}

      {/* SUB-TAB 4: EARNED LEAVE REGISTER (FORM XX — SHARED WITH ASSOCIATE PAYROLL) */}
      {subTab === 'formxx' && (
        <LeaveWithWagesPanel
          dark={dark}
          membersOverride={staff}
          leavesMapOverride={leavesMap}
        />
      )}

      {/* SUB-TAB 5: TAX & YTD (SHARED WITH ASSOCIATE PAYROLL — FULL 80C/80D/HRA PROOF VERIFICATION) */}
      {subTab === 'tax' && (
        <TaxYtdPanel
          dark={dark}
          membersOverride={staff}
          cycleOverridesOverride={cycleOverrides}
          fnfLwdMapOverride={fnfLwdMap}
        />
      )}

      {/* SUB-TAB 6: MoM VARIANCE (COMPARE ACTIVE CYCLE VS PREVIOUS MONTH) */}
      {subTab === 'variance' && (() => {
        const prevCycle = getPreviousCycle(activeCycle, 1);
        const varianceRows = payrollRows.map((cur) => {
          const baseMember = staff.find((s) => s.id === cur.associateId);
          if (!baseMember) return null;
          const prevResolved = resolveCoreCycleMember(
            baseMember,
            prevCycle,
            cycleOverrides[prevCycle]?.[baseMember.id]
          );
          const prevPr = computePayroll(
            prevResolved,
            prevCycle,
            fnfLwdMap.get(baseMember.id),
            minWagesConfig.table,
            0,
            0,
            undefined,
            internalClient
          );
          const netDelta = cur.netTakeHome - prevPr.netTakeHome;
          const grossDelta = cur.earnedGross - prevPr.earnedGross;
          const pctDelta =
            prevPr.netTakeHome > 0
              ? Number(((netDelta / prevPr.netTakeHome) * 100).toFixed(1))
              : 0;
          return {
            id: cur.associateId,
            empCode: cur.empCode,
            fullName: cur.fullName,
            department: baseMember.department || 'Core',
            prevGross: prevPr.earnedGross,
            curGross: cur.earnedGross,
            grossDelta,
            prevNet: prevPr.netTakeHome,
            curNet: cur.netTakeHome,
            netDelta,
            pctDelta,
            isHigh: Math.abs(pctDelta) >= 10,
          };
        }).filter((x): x is NonNullable<typeof x> => Boolean(x));

        const highVarCount = varianceRows.filter((v) => v.isHigh).length;
        const totNetDelta = varianceRows.reduce((s, v) => s + v.netDelta, 0);

        return (
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
              <div className="font-extrabold text-indigo-400 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4" /> Month-over-Month Payroll Variance ({prevCycle} → {activeCycle})
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span className={totNetDelta >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                  Net Delta: {totNetDelta >= 0 ? `+${inr(totNetDelta)}` : `-${inr(Math.abs(totNetDelta))}`}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${highVarCount > 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/15 text-emerald-400'}`}>
                  {highVarCount} High Variance (&ge;10%)
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                  <tr>
                    <th className="p-3">Core Member &amp; Dept</th>
                    <th className="p-3 text-right">Prev Gross ({prevCycle})</th>
                    <th className="p-3 text-right">Curr Gross ({activeCycle})</th>
                    <th className="p-3 text-right">Prev Net</th>
                    <th className="p-3 text-right">Curr Net</th>
                    <th className="p-3 text-right">Net Variance</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                  {varianceRows.map((v) => (
                    <tr key={v.id} className={v.isHigh ? 'bg-amber-500/5' : ''}>
                      <td className="p-3 font-sans">
                        <div className="font-bold flex items-center gap-1.5">
                          <span>{v.fullName}</span>
                          {v.isHigh && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                              {v.pctDelta >= 0 ? `+${v.pctDelta}%` : `${v.pctDelta}%`}
                            </span>
                          )}
                        </div>
                        <div className={`font-mono text-[10px] ${muted}`}>{v.empCode} • {v.department}</div>
                      </td>
                      <td className="p-3 text-right">{inr(v.prevGross)}</td>
                      <td className="p-3 text-right font-bold">{inr(v.curGross)}</td>
                      <td className="p-3 text-right">{inr(v.prevNet)}</td>
                      <td className="p-3 text-right font-bold text-emerald-400">{inr(v.curNet)}</td>
                      <td className={`p-3 text-right font-extrabold ${v.netDelta > 0 ? 'text-emerald-400' : v.netDelta < 0 ? 'text-rose-400' : muted}`}>
                        {v.netDelta > 0 ? `+${inr(v.netDelta)}` : v.netDelta < 0 ? `-${inr(Math.abs(v.netDelta))}` : '₹0'}
                      </td>
                    </tr>
                  ))}
                  {varianceRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className={`p-8 text-center font-sans ${muted}`}>
                        No Core Team payroll rows to compare.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* SUB-TAB 4: ADVANCES & STAFF LOANS */}
      {subTab === 'advances' && (
        <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-amber-400" /> Core Team Salary Advances &amp; Staff Loans ({advances.length})
              </h4>
              <p className={`text-[11px] ${muted}`}>
                Approved active EMIs are automatically deducted in the Core Team payroll run. Approval restricted to Super Admin / HR Head.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAdvModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Issue Advance
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                <tr>
                  <th className="p-2.5">Member</th>
                  <th className="p-2.5">Type / Date</th>
                  <th className="p-2.5 text-right">Principal</th>
                  <th className="p-2.5 text-right">Monthly EMI</th>
                  <th className="p-2.5 text-right">Recovered / Bal</th>
                  <th className="p-2.5">Approval</th>
                  <th className="p-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {advances.map((a) => {
                  const bal = Math.max(0, a.principalAmount - a.recoveredAmount);
                  const appStatus = a.approvalStatus ?? 'Approved';
                  return (
                    <tr key={a.id}>
                      <td className="p-2.5">
                        <div className="font-bold">{a.associateName}</div>
                        <div className={`text-[10px] ${muted}`}>{a.reason}</div>
                      </td>
                      <td className="p-2.5">
                        <div>{a.type}</div>
                        <div className={`text-[10px] font-mono ${muted}`}>{a.issueDate}</div>
                      </td>
                      <td className="p-2.5 text-right font-mono">{inr(a.principalAmount)}</td>
                      <td className="p-2.5 text-right font-mono">{inr(a.monthlyEmi)}</td>
                      <td className="p-2.5 text-right font-mono">
                        <div>{inr(a.recoveredAmount)}</div>
                        <div className={`text-[10px] ${bal > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                          Bal: {inr(bal)}
                        </div>
                      </td>
                      <td className="p-2.5">
                        <StatusPill status={appStatus === 'Pending' ? 'Pending' : a.status} />
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                        {appStatus === 'Pending' && (
                          <>
                            <button
                              type="button"
                              disabled={!canApprove}
                              onClick={() => decideAdvance(a.id, 'Approved')}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={!canApprove}
                              onClick={() => decideAdvance(a.id, 'Rejected')}
                              className="rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {appStatus === 'Approved' && a.status === 'Active' && bal > 0 && (
                          <button
                            type="button"
                            disabled={!canApprove}
                            onClick={() => postAdvanceEmi(a)}
                            className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2 py-1 text-[10px] font-bold text-indigo-400 disabled:opacity-40 cursor-pointer"
                          >
                            Post EMI
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {advances.length === 0 && (
                  <tr>
                    <td colSpan={7} className={`p-6 text-center ${muted}`}>
                      No Core Team advances or loans logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Department-Wise Balanced Internal Salary JV (Register Sub-Tab) */}
      {subTab === 'register' && (
      <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-xs font-extrabold">Department-Wise Internal Salary Journal Voucher ({activeCycle})</h4>
            <p className={`text-[11px] ${muted}`}>
              Balanced: <strong className={jvSummary.balanced ? 'text-emerald-400' : 'text-rose-400'}>{jvSummary.balanced ? 'YES' : 'NO'}</strong> • Debit: {inr(jvSummary.totalDebit)} • Credit: {inr(jvSummary.totalCredit)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportPack('jv')}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
          >
            <Download className="w-3 h-3" /> Download Tally/Zoho JV CSV
          </button>
        </div>
        <div className="overflow-x-auto max-h-60">
          <table className="w-full text-left text-[11px]">
            <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
              <tr>
                <th className="p-2">Code</th>
                <th className="p-2">Ledger Account</th>
                <th className="p-2">Department</th>
                <th className="p-2 text-right">Debit</th>
                <th className="p-2 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {jvSummary.lines.map((ln, idx) => (
                <tr key={`${ln.accountCode}-${idx}`}>
                  <td className="p-2 font-mono">{ln.accountCode}</td>
                  <td className="p-2 font-semibold">{ln.accountName}</td>
                  <td className="p-2">{ln.department}</td>
                  <td className="p-2 text-right font-mono">{ln.debit > 0 ? inr(ln.debit) : '—'}</td>
                  <td className="p-2 text-right font-mono">{ln.credit > 0 ? inr(ln.credit) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Unified Pre-Payroll Exception Gate Modal */}
      {exceptionOpen && (
        <Modal
          title={`Core Team Pre-Payroll Exception Gate — ${activeCycle}`}
          subtitle={`${exceptionReport.blockers.length} Blocker(s) • ${exceptionReport.warnings.length} Warning(s)`}
          onClose={() => setExceptionOpen(false)}
          dark={dark}
          maxW="max-w-2xl"
        >
          <div className="space-y-3 text-xs">
            {exceptionReport.blockers.length === 0 && exceptionReport.warnings.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-emerald-300 font-bold">
                Zero blockers or warnings detected! Core Team payroll is ready to lock.
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {[...exceptionReport.blockers, ...exceptionReport.warnings].map((ex) => (
                  <div
                    key={ex.id}
                    className={`rounded-xl border p-3 flex items-start justify-between gap-2 ${
                      ex.severity === 'blocker'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    <div>
                      <div className="font-bold">
                        {ex.fullName} <span className="font-mono">({ex.empCode})</span>
                      </div>
                      <div className="text-[11px] mt-0.5">{ex.message}</div>
                    </div>
                    <span className="rounded px-2 py-0.5 text-[9px] font-extrabold uppercase">
                      {ex.severity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Shared Bulk Dispatch Modal */}
      {dispatchOpen && (
        <BulkDispatchModal
          dark={dark}
          scopedAssociates={resolvedMembers}
          selectedIds={selRowIds}
          onClose={() => setDispatchOpen(false)}
        />
      )}

      {/* Shared Balanced Accounting JV Modal (Tally Prime / Zoho Books) */}
      {jvModalOpen && (
        <AccountingJvAndPnlModal
          dark={dark}
          membersOverride={staff}
          payrollRowsOverride={payrollRows}
          isInternal
          onClose={() => setJvModalOpen(false)}
        />
      )}

      {/* Shared Retroactive Arrears & VDA Calculator Modal */}
      {arrearsOpen && (
        <ArrearsCalculatorModal
          dark={dark}
          membersOverride={staff}
          cycleOverridesOverride={cycleOverrides}
          fnfLwdMapOverride={fnfLwdMap}
          onPatchOverride={patchCoreCycleOverride}
          isInternal
          onClose={() => setArrearsOpen(false)}
        />
      )}

      {/* Bulk Arrears Provision Modal (1:1 Associate Parity) */}
      {bulkArrearsOpen && (
        <BulkArrearsModal
          dark={dark}
          cycle={activeCycle}
          scopeLabel="Core Team"
          members={resolvedMembers}
          onClose={() => setBulkArrearsOpen(false)}
          onApply={(entries, mode) => {
            const byId = new Map(resolvedMembers.map((m) => [m.id, m]));
            entries.forEach((e) => {
              const cur = byId.get(e.associateId)?.arrearsAmount || 0;
              patchCoreCycleOverride(e.associateId, {
                arrearsAmount: mode === 'add' ? cur + e.arrearsAmount : e.arrearsAmount,
                arrearsReason: e.arrearsReason,
              });
            });
            const tot = entries.reduce((s, e) => s + e.arrearsAmount, 0);
            logAudit(activeUser.fullName, `Applied Core Team Bulk Arrears (${inr(tot)}) to ${entries.length} member(s) for ${activeCycle}`);
            toast('Core Team Bulk Arrears Applied', `Updated ${entries.length} member(s) (+${inr(tot)}) in ${activeCycle}.`);
          }}
        />
      )}
      {publishCtrlOpen && (
        <PayslipPublishControlModal
          dark={dark}
          cycle={activeCycle}
          scope="coreTeam"
          isCoreLocked={isLocked}
          coreHeadcount={payrollRows.length}
          onClose={() => setPublishCtrlOpen(false)}
        />
      )}

      {/* Shared Mid-Month Split-Cycle Calculator Modal */}
      {splitOpen && (
        <SplitCycleModal
          dark={dark}
          membersOverride={resolvedMembers}
          onPatchOverride={patchCoreCycleOverride}
          isInternal
          onClose={() => setSplitOpen(false)}
        />
      )}

      {/* Cycle Override Modal */}
      {overrideTargetId && (
        <Modal
          title={`Cycle Payroll Inputs — ${staff.find((s) => s.id === overrideTargetId)?.fullName ?? ''}`}
          subtitle={`Cycle: ${activeCycle} (${cycleDays} days)`}
          onClose={() => setOverrideTargetId(null)}
          dark={dark}
          maxW="max-w-xl"
        >
          <div className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Payable Days (0–{cycleDays})</label>
                <NumberInput
                  value={ovDraft.payableDays ?? cycleDays}
                  onValueChange={(v) => setOvDraft({ ...ovDraft, payableDays: v })}
                  min={0}
                  max={cycleDays}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Overtime Hours</label>
                <NumberInput
                  value={ovDraft.overtimeHours ?? 0}
                  onValueChange={(v) => setOvDraft({ ...ovDraft, overtimeHours: v })}
                  min={0}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Arrears Amount (₹)</label>
                <NumberInput
                  value={ovDraft.arrearsAmount ?? 0}
                  onValueChange={(v) => setOvDraft({ ...ovDraft, arrearsAmount: v })}
                  min={0}
                  allowDecimal={false}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Arrears Reason</label>
                <input
                  value={ovDraft.arrearsReason ?? ''}
                  onChange={(e) => setOvDraft({ ...ovDraft, arrearsReason: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Variable Incentive / Bonus (₹)</label>
                <NumberInput
                  value={ovDraft.variableIncentive ?? 0}
                  onValueChange={(v) => setOvDraft({ ...ovDraft, variableIncentive: v })}
                  min={0}
                  allowDecimal={false}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Incentive Label</label>
                <input
                  value={ovDraft.variableIncentiveLabel ?? ''}
                  onChange={(e) => setOvDraft({ ...ovDraft, variableIncentiveLabel: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Ad-hoc Recovery (₹)</label>
                <NumberInput
                  value={ovDraft.adhocRecovery ?? 0}
                  onValueChange={(v) => setOvDraft({ ...ovDraft, adhocRecovery: v })}
                  min={0}
                  allowDecimal={false}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Recovery Reason</label>
                <input
                  value={ovDraft.adhocRecoveryReason ?? ''}
                  onChange={(e) => setOvDraft({ ...ovDraft, adhocRecoveryReason: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(ovDraft.salaryHold)}
                  onChange={(e) => setOvDraft({ ...ovDraft, salaryHold: e.target.checked })}
                />
                <span className="font-bold text-rose-400">Hold Salary Payout</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(ovDraft.supplementaryBatch)}
                  onChange={(e) => setOvDraft({ ...ovDraft, supplementaryBatch: e.target.checked })}
                />
                <span className="font-bold text-violet-400">Supplementary Batch 2</span>
              </label>
            </div>
            {ovDraft.salaryHold && (
              <input
                value={ovDraft.salaryHoldReason ?? ''}
                onChange={(e) => setOvDraft({ ...ovDraft, salaryHoldReason: e.target.value })}
                placeholder="Reason for salary hold..."
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOverrideTargetId(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                Cancel
              </button>
              <button type="button" onClick={saveOverride} className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer">
                Save Cycle Inputs
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Issue Advance Modal */}
      {advModalOpen && (
        <Modal
          title="Issue Core Team Salary Advance / Loan"
          subtitle={canApprove ? 'Auto-approved (Super Admin / HR Head)' : 'Submits to Super Admin / HR Head approval queue'}
          onClose={() => setAdvModalOpen(false)}
          dark={dark}
          maxW="max-w-lg"
        >
          <div className="space-y-3 text-xs">
            {!canApprove && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-300 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                This request will require Super Admin or HR Head approval before EMI deduction starts.
              </div>
            )}
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Core Team Member</label>
              <select
                value={advForm.staffId}
                onChange={(e) => setAdvForm({ ...advForm, staffId: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                <option value="">-- Select Member --</option>
                {staff.filter((s) => s.status !== 'Exited').map((s) => (
                  <option key={s.id} value={s.id}>{s.fullName} ({s.empCode})</option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Type</label>
                <select
                  value={advForm.type}
                  onChange={(e) => setAdvForm({ ...advForm, type: e.target.value as InternalSalaryAdvance['type'] })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="Salary Advance">Salary Advance</option>
                  <option value="Staff Loan">Staff Loan</option>
                  <option value="Field Imprest">Field Imprest</option>
                </select>
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Principal (₹)</label>
                <NumberInput
                  value={advForm.principalAmount}
                  onValueChange={(v) => setAdvForm({ ...advForm, principalAmount: v })}
                  min={0}
                  allowDecimal={false}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Monthly EMI (₹)</label>
                <NumberInput
                  value={advForm.monthlyEmi}
                  onValueChange={(v) => setAdvForm({ ...advForm, monthlyEmi: v })}
                  min={0}
                  allowDecimal={false}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Reason</label>
              <input
                value={advForm.reason}
                onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })}
                placeholder="Medical / Emergency / Travel imprest"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdvModalOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                Cancel
              </button>
              <button type="button" onClick={createAdvance} className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer">
                Submit Advance
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Hold Salary Modal */}
      {holdModalMemberId && (() => {
        const target = staff.find((s) => s.id === holdModalMemberId);
        return (
          <Modal
            dark={dark}
            title={`Hold Salary — ${target?.fullName ?? 'Core Member'}`}
            subtitle={`Excludes member from ${activeCycle} Bank NEFT payout until released`}
            onClose={() => setHoldModalMemberId(null)}
          >
            <div className="space-y-3 text-xs">
              <div>
                <label className={`block text-[10px] font-bold uppercase mb-1 ${muted}`}>
                  Hold Reason
                </label>
                <input
                  value={holdReasonInput}
                  onChange={(e) => setHoldReasonInput(e.target.value)}
                  placeholder="Pending HR / Attendance Verification"
                  className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setHoldModalMemberId(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    patchCycleOverride(holdModalMemberId, {
                      salaryHold: true,
                      salaryHoldReason: holdReasonInput.trim() || 'Salary Hold',
                    });
                    logAudit(
                      activeUser.fullName,
                      `Placed Core Team salary hold on ${target?.fullName ?? holdModalMemberId} (${activeCycle}): ${holdReasonInput.trim() || 'Salary Hold'}`
                    );
                    toast('Salary Placed on Hold', `${target?.fullName ?? 'Member'} excluded from ${activeCycle} Bank NEFT.`, 'warning');
                    setHoldModalMemberId(null);
                  }}
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  Confirm Hold
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};

