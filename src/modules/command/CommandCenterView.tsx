import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { NavSection } from '../../types/hrms.types';
import { getCycleMeta, getSurroundingCycles, getTodayIso } from '../../config/statutory.config';
import { compactInr, inr } from '../../engine/formatters';
import { computePayroll, resolveCycleAssociate } from '../../engine/payroll.engine';
import { scanPayrollAnomalies } from '../../engine/anomalyRadar.engine';
import { computeFnfTwoClockSla } from '../../engine/fnfSla.engine';
import { useAttendanceRegularizations } from '../../services/attendance.store';
import {
  computeComplianceHealth,
  computeExpiryRadar,
  computeFundingCostMargin,
  computeHiringAttritionSummary,
  computeUnbilledWip,
} from '../../engine/misReports.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { NumberInput } from '../../components/ui/NumberInput';
import { useSalaryRevisionApprovals } from '../../services/approvals.store';
import { useResignations } from '../../services/ops.store';
import { useMasterRules } from '../../services/masterRules.store';
import { evaluateWagePaymentSla } from '../../engine/nlcOshwc.engine';
import { storageRepo } from '../../services/storageRepository';

export const CommandCenterView: React.FC<{ dark: boolean; onNavigate?: (section: NavSection, subTab?: string) => void }> = ({ dark, onNavigate }) => {
  const {
    clients,
    associates,
    payrollRows,
    compliance,
    stats,
    activeCycle,
    cycleOverrides,
    fnfLwdMap,
    minWagesConfig,
    agencyProfile,
    invoices,
    notes,
    claims,
    fnfs,
    candidates,
    openFlagsCount,
    storageSaveFailed,
    lastBackupAt,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const { revisions: salaryRevApprovals } = useSalaryRevisionApprovals();
  const { resignations } = useResignations();
  const { rules: masterRules } = useMasterRules();
  const wageSla = useMemo(() => evaluateWagePaymentSla({ cycle: activeCycle, todayIso: getTodayIso(), rules: masterRules }), [activeCycle, masterRules]);
  const { regularizations: cycleRegularizations } = useAttendanceRegularizations();
  const anomalyRadar = useMemo(
    () =>
      scanPayrollAnomalies({
        cycle: activeCycle,
        currentRows: payrollRows,
        associates,
        regularizations: cycleRegularizations,
      }),
    [activeCycle, payrollRows, associates, cycleRegularizations]
  );
  const fnfTwoClockSummary = useMemo(() => {
    const todayIso = getTodayIso();
    let wageBreached = 0;
    let gratuityBreached = 0;
    let dueSoon = 0;
    fnfs.forEach((rec) => {
      const sla = computeFnfTwoClockSla({
        exitDateIso: rec.lastWorkingDay,
        todayIso,
        wagesSettled: Boolean(rec.earnedWagesSettled || rec.status === 'Settled'),
        gratuityApplicable: Boolean(rec.gratuityApplicable),
        gratuitySettled: rec.status === 'Settled',
      });
      if (sla.wageClockStatus === 'BREACHED') wageBreached += 1;
      if (sla.gratuityClockStatus === 'BREACHED') gratuityBreached += 1;
      if (sla.wageClockStatus === 'DUE_SOON' || sla.gratuityClockStatus === 'DUE_SOON') dueSoon += 1;
    });
    return { wageBreached, gratuityBreached, dueSoon, totalOpen: fnfs.filter((f) => f.status !== 'Settled').length };
  }, [fnfs]);
  const [fundingRatePct, setFundingRatePct] = useState<number>(11);
  const [activeInboxBucket, setActiveInboxBucket] = useState<'none' | 'all' | 'approvals' | 'kyc' | 'neft' | 'expiries' | 'challans'>('none');
  const [radarDays, setRadarDays] = useState<30 | 60 | 90>(60);
  const [radarKindFilter, setRadarKindFilter] = useState<'ALL' | 'Client PO / SOW' | 'Associate Contract'>('ALL');
  const [showHealthBreakdown, setShowHealthBreakdown] = useState<boolean>(false);
  const [chartMetric, setChartMetric] = useState<'bill_ctc' | 'spread' | 'headcount' | 'statutory'>('bill_ctc');
  const [selectedCycleBar, setSelectedCycleBar] = useState<string | null>(null);
  const [marginView, setMarginView] = useState<'margin_wip' | 'top_clients'>('margin_wip');
  const [footprintDim, setFootprintDim] = useState<'state' | 'client' | 'category' | 'status'>('state');
  const [showAllFootprint, setShowAllFootprint] = useState<boolean>(false);
  const [selectedFootprintKey, setSelectedFootprintKey] = useState<string | null>(null);

  const confirmedAssociates = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );
  const preJoinCount = associates.length - confirmedAssociates.length;

  const sourcingCount = confirmedAssociates.filter((a) => a.engagementType !== 'Transfer').length;
  const transferCount = confirmedAssociates.length - sourcingCount;

  // Stage 6A Executive Analytics
  const funding = useMemo(
    () =>
      computeFundingCostMargin({
        monthlyBilling: stats.billing,
        monthlyEmployerCtc: stats.ctc,
        invoices,
        notes,
        clients,
        annualInterestRatePct: fundingRatePct,
      }),
    [stats.billing, stats.ctc, invoices, notes, clients, fundingRatePct]
  );

  const wip = useMemo(
    () =>
      computeUnbilledWip({
        activeCycle,
        clients,
        associates,
        payrollRows,
        claims,
        fnfs,
        invoices,
      }),
    [activeCycle, clients, associates, payrollRows, claims, fnfs, invoices]
  );

  const health = useMemo(
    () => computeComplianceHealth(associates, payrollRows, compliance),
    [associates, payrollRows, compliance]
  );

  const complianceBreakdown = useMemo(() => {
    const ascById = new Map(associates.map((a) => [a.id, a]));
    const activeAscs = associates.filter((a) => a.status !== 'Exited');
    const kycGaps = activeAscs
      .map((a) => {
        const missing: string[] = [];
        if (!a.panNumber?.trim()) missing.push('PAN');
        if (!a.uanNumber?.trim()) missing.push('UAN');
        if (!a.bankAccountNumber || a.bankAccountNumber.replace(/\D/g, '').length < 9) missing.push('Bank A/C');
        if (!a.ifscCode || a.ifscCode.trim().length !== 11) missing.push('IFSC');
        return { asc: a, missing };
      })
      .filter((x) => x.missing.length > 0);

    const wageGaps = payrollRows
      .filter((pr) => pr.belowMinWage || pr.belowMandatoryHra || pr.below50PctBasic)
      .map((pr) => {
        const asc = ascById.get(pr.associateId);
        const issues: string[] = [];
        if (pr.belowMinWage) issues.push('Below State Min Wage');
        if (pr.belowMandatoryHra) issues.push('HRA Shortfall');
        if (pr.below50PctBasic) issues.push('Basic < 50% Wage Code');
        return {
          associateId: pr.associateId,
          fullName: asc?.fullName ?? pr.associateId,
          empCode: asc?.empCode || asc?.applicationRef || 'EMP',
          issues,
        };
      });

    const pendingFilings = compliance.filter((c) => c.status !== 'Filed');
    const expiringPoOrContracts = computeExpiryRadar(clients, associates, 60);

    const kycPct = activeAscs.length > 0 ? Math.round(((activeAscs.length - kycGaps.length) / activeAscs.length) * 100) : 100;
    const wagePct = payrollRows.length > 0 ? Math.round(((payrollRows.length - wageGaps.length) / payrollRows.length) * 100) : 100;
    const filingPct = compliance.length > 0 ? Math.round(((compliance.length - pendingFilings.length) / compliance.length) * 100) : 100;
    const poDenom = Math.max(1, clients.reduce((s, c) => s + c.workLocations.reduce((ls, l) => ls + l.pos.length, 0), 0));
    const poExpiringOnly = expiringPoOrContracts.filter((e) => e.kind === 'Client PO / SOW').length;
    const clraPoPct = Math.max(0, Math.round(((poDenom - Math.min(poDenom, poExpiringOnly)) / poDenom) * 100));

    return {
      kycGaps,
      wageGaps,
      pendingFilings,
      expiringPoOrContracts,
      kycPct,
      wagePct,
      filingPct,
      clraPoPct,
      totalPending:
        kycGaps.length +
        wageGaps.length +
        pendingFilings.length +
        expiringPoOrContracts.length,
    };
  }, [associates, payrollRows, compliance, clients]);

  const expiryItems = useMemo(
    () => computeExpiryRadar(clients, associates, radarDays),
    [clients, associates, radarDays]
  );

  const funnel = useMemo(
    () => computeHiringAttritionSummary(candidates, associates, fnfs),
    [candidates, associates, fnfs]
  );

  // Unified "Needs Action Today" Morning Triage Inbox (Built for 100k+ Scale)
  const needsActionToday = useMemo(() => {
    const todayMs = new Date(`${getTodayIso()}T00:00:00`).getTime();
    const daysFromToday = (iso?: string): number | null => {
      if (!iso) return null;
      const ms = new Date(`${iso}T00:00:00`).getTime();
      return Number.isNaN(ms) ? null : Math.ceil((ms - todayMs) / 86_400_000);
    };

    // 1. Pending Client Approvals (Full itemized lists, not just counts)
    const pendingProformaList = invoices.filter((i) => i.workflowStage === 'Proforma');
    const pendingRevList = salaryRevApprovals.filter(
      (r) => r.status === 'Pending Client Approval'
    );
    const pendingResignList = resignations.filter(
      (r) => r.status === 'Pending Client Review' || r.status === 'Revocation Requested'
    );
    const pendingTimesheetList = confirmedAssociates.filter(
      (a) => a.status !== 'Exited' && a.timesheetStatus !== 'Approved'
    );
    const pendingTimesheetsByClient = Array.from(
      pendingTimesheetList.reduce<Map<string, { clientName: string; count: number }>>((acc, a) => {
        const cur = acc.get(a.clientId) ?? { clientName: a.clientName, count: 0 };
        cur.count += 1;
        acc.set(a.clientId, cur);
        return acc;
      }, new Map()).entries()
    ).map(([clientId, info]) => ({ clientId, ...info }));

    const pendingProformas = pendingProformaList.length;
    const pendingRevApprovals = pendingRevList.length;
    const pendingResigns = pendingResignList.length;
    const pendingTimesheets = pendingTimesheetList.length;
    const clientApprovalsTotal =
      pendingProformas + pendingRevApprovals + pendingResigns + pendingTimesheets;

    // 2. Pre-Joiners with DOJ <= 3 days (or overdue) missing KYC (PAN / Bank / IFSC)
    const urgentPreJoiners = associates
      .filter((a) => {
        if (a.status !== 'Pre-Joining') return false;
        const d = daysFromToday(a.joiningDate);
        const kycIncomplete =
          !a.panNumber ||
          !a.bankAccountNumber ||
          a.bankAccountNumber.replace(/\D/g, '').length < 9 ||
          !a.ifscCode ||
          a.ifscCode.length !== 11;
        return kycIncomplete && (d === null || d <= 3);
      })
      .map((a) => {
        const missing: string[] = [];
        if (!a.panNumber) missing.push('PAN');
        if (!a.bankAccountNumber || a.bankAccountNumber.replace(/\D/g, '').length < 9) missing.push('Bank A/C');
        if (!a.ifscCode || a.ifscCode.length !== 11) missing.push('IFSC');
        return { ...a, missingKyc: missing };
      });

    // 3. Bounced Bank NEFTs awaiting Batch 2 retry (from MIS Reverse-Feed store)
    let bouncedNeftList: { empCode: string; associateName: string; amount: number; reason: string }[] = [];
    try {
      const raw = storageRepo.getItem('apxio_bank_reverse_feed_v1');
      if (raw) {
        const map = JSON.parse(raw) as Record<
          string,
          { empCode?: string; associateName?: string; amount?: number; status?: string; reason?: string }[]
        >;
        bouncedNeftList = (map[activeCycle] ?? [])
          .filter((r) => r.status === 'Bounced')
          .map((r) => ({
            empCode: r.empCode || 'EMP',
            associateName: r.associateName || 'Associate',
            amount: Number(r.amount) || 0,
            reason: r.reason || 'Bank NEFT Bounced',
          }));
      }
    } catch {
      bouncedNeftList = [];
    }
    const bouncedNeftCount = bouncedNeftList.length;

    // 4. Contracts & Client POs expiring in <= 30 days
    const expiring30d = computeExpiryRadar(clients, associates, 30);

    // 5. Pending Statutory Challans due within 7 days (or overdue)
    const dueChallans7d = compliance.filter((c) => {
      if (c.status === 'Filed') return false;
      const d = daysFromToday(c.dueDate);
      return d !== null && d <= 7;
    });

    const totalItems =
      clientApprovalsTotal +
      urgentPreJoiners.length +
      bouncedNeftCount +
      expiring30d.length +
      dueChallans7d.length;

    return {
      totalItems,
      clientApprovalsTotal,
      pendingProformas,
      pendingRevApprovals,
      pendingResigns,
      pendingTimesheets,
      pendingProformaList,
      pendingRevList,
      pendingResignList,
      pendingTimesheetsByClient,
      urgentPreJoiners,
      bouncedNeftCount,
      bouncedNeftList,
      expiring30d,
      dueChallans7d,
    };
  }, [
    invoices,
    salaryRevApprovals,
    resignations,
    confirmedAssociates,
    associates,
    activeCycle,
    clients,
    compliance,
  ]);

  const liveTrajectory = useMemo(() => {
    if (confirmedAssociates.length === 0) return [];
    const last6Cycles = getSurroundingCycles(activeCycle, 5, 0);
    return last6Cycles.map((cyc) => {
      const meta = getCycleMeta(cyc);
      let bill = 0;
      let ctc = 0;
      let headcount = 0;
      let statutory = 0;
      confirmedAssociates.forEach((a) => {
        const resolved = resolveCycleAssociate(a, cyc, cycleOverrides, fnfLwdMap.get(a.id));
        const pr = computePayroll(resolved, cyc, fnfLwdMap.get(a.id), minWagesConfig.table);
        bill += pr.billAmount;
        ctc += pr.totalEmployerCTC;
        if (pr.payableDays > 0) headcount += 1;
        statutory +=
          pr.epfEmployee +
          pr.epfEmployer +
          pr.edliAndAdmin +
          pr.esicEmployee +
          pr.esicEmployer +
          pr.professionalTax +
          pr.lwfEmployee +
          pr.lwfEmployer +
          pr.tdsEstimated;
      });
      const spread = Math.max(0, bill - ctc);
      const marginPct = bill > 0 ? Number(((spread / bill) * 100).toFixed(1)) : 0;
      return {
        cycle: cyc,
        month: meta.monthShort,
        bill,
        ctc,
        spread,
        marginPct,
        headcount,
        statutory,
      };
    });
  }, [confirmedAssociates, activeCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table]);

  const peakChartValue = useMemo(() => {
    const maxVal = liveTrajectory.reduce((mx, t) => {
      if (chartMetric === 'spread') return Math.max(mx, t.spread);
      if (chartMetric === 'headcount') return Math.max(mx, t.headcount);
      if (chartMetric === 'statutory') return Math.max(mx, t.statutory);
      return Math.max(mx, t.bill, t.ctc);
    }, 0);
    return maxVal > 0 ? maxVal * 1.12 : 1;
  }, [liveTrajectory, chartMetric]);

  const activeTrajectoryPoint = useMemo(() => {
    if (liveTrajectory.length === 0) return null;
    const targetCycle = selectedCycleBar ?? activeCycle;
    return (
      liveTrajectory.find((t) => t.cycle === targetCycle) ??
      liveTrajectory[liveTrajectory.length - 1]
    );
  }, [liveTrajectory, selectedCycleBar, activeCycle]);

  const topClientMargins = useMemo(() => {
    const ascClientIdMap = new Map(associates.map((a) => [a.id, a.clientId]));
    const byClient = new Map<string, { clientId: string; name: string; billing: number; margin: number; hc: number }>();
    payrollRows.forEach((pr) => {
      const cid = ascClientIdMap.get(pr.associateId) ?? pr.clientName;
      const cur = byClient.get(cid) ?? {
        clientId: cid,
        name: pr.clientName,
        billing: 0,
        margin: 0,
        hc: 0,
      };
      cur.billing += pr.billAmount;
      cur.margin += pr.grossMarginAmount;
      if (pr.payableDays > 0) cur.hc += 1;
      byClient.set(cid, cur);
    });
    return Array.from(byClient.values()).sort((a, b) => b.margin - a.margin);
  }, [payrollRows, associates]);

  const footprintRows = useMemo(() => {
    const billingByAsc = new Map(payrollRows.map((r) => [r.associateId, r.billAmount]));
    const bucket = new Map<string, { key: string; count: number; billing: number }>();
    confirmedAssociates.forEach((a) => {
      const key =
        footprintDim === 'state'
          ? a.state
          : footprintDim === 'client'
          ? a.clientName || 'Unassigned'
          : footprintDim === 'category'
          ? a.category || 'Standard'
          : a.status;
      const cur = bucket.get(key) ?? { key, count: 0, billing: 0 };
      cur.count += 1;
      cur.billing += billingByAsc.get(a.id) ?? 0;
      bucket.set(key, cur);
    });
    return Array.from(bucket.values()).sort((a, b) => b.count - a.count);
  }, [confirmedAssociates, payrollRows, footprintDim]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">
            {agencyProfile.tradeName || 'Apxio'} Command Center
          </h1>
          <PageInfoPopover
            dark={dark}
            summary={`${agencyProfile.legalName} • Command Center (${activeCycle})`}
            items={[
              'Live 6-Month Billing vs. Employer CTC trajectory & Funding-Cost Net Margin after DSO/OD interest',
              'Real-time Unbilled Revenue (WIP) tracker across Payroll, Reimbursements & F&F',
              '30/60/90-Day Contract & Client PO Expiry Radar with urgent renewal alerts',
              'Compliance Health Score, Hiring vs. Attrition Funnel & Pan-India State Footprint',
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate?.('payroll')}
            title={`Code on Wages Sec. 17(1): Monthly wages due on or before day ${wageSla.dueDayOfMonth} (${wageSla.dueDateIso})`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold cursor-pointer transition ${
              wageSla.status === 'BREACHED'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                : wageSla.status === 'DUE_SOON'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-400'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Wage SLA ({wageSla.dueDateIso}):{' '}
            {wageSla.daysRemaining < 0
              ? `Overdue ${Math.abs(wageSla.daysRemaining)}d`
              : `${wageSla.daysRemaining}d left`}
          </button>
          <button
            type="button"
            onClick={() => setShowHealthBreakdown((prev) => !prev)}
            title="Click to inspect exact pending items across all 4 Compliance Score buckets (35/35/20/10)"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-400 cursor-pointer transition"
          >
            <Activity className="w-3.5 h-3.5" /> Health Score: {health.score}%
            <span className="text-[10px] opacity-80 font-mono">
              ({complianceBreakdown.totalPending} Pending • {showHealthBreakdown ? 'Hide' : 'Details'})
            </span>
          </button>
          {openFlagsCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5" /> {openFlagsCount} Open Flag(s)
            </span>
          )}
        </div>
      </div>

      {(storageSaveFailed ||
        !lastBackupAt ||
        Math.floor(
          (new Date(`${getTodayIso()}T00:00:00`).getTime() -
            new Date(`${lastBackupAt}T00:00:00`).getTime()) /
            86_400_000
        ) >= 7) && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            storageSaveFailed
              ? 'border-rose-500/50 bg-rose-500/10 text-rose-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {storageSaveFailed
              ? 'Browser Storage Full — Auto-Save is paused! Open Settings → Export Backup (.json) immediately.'
              : lastBackupAt
              ? `Backup Reminder: Last JSON backup was exported on ${lastBackupAt}. Export a fresh snapshot in Settings → Backup.`
              : 'Backup Reminder: No JSON backup exported yet in this browser profile. Export regularly from Settings → Backup.'}
          </span>
        </div>
      )}

      {/* EXCEPTION-FIRST COMMAND COCKPIT STRIP (ANOMALY RADAR + 2-CLOCK F&F SLA) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onNavigate?.('payroll')}
          className={`text-left rounded-2xl border px-4 py-3 transition cursor-pointer flex items-center justify-between gap-3 ${
            anomalyRadar.criticalCount > 0
              ? 'border-rose-500/45 bg-rose-500/10 hover:bg-rose-500/15'
              : anomalyRadar.warningCount > 0
              ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15'
              : `${card} hover:border-emerald-500/40`
          }`}
        >
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-400">
              Exception Cockpit • Pre-Lock Payroll Anomaly Radar
            </div>
            <div className={`text-xs mt-0.5 ${muted}`}>
              {anomalyRadar.criticalCount > 0 || anomalyRadar.warningCount > 0
                ? `${anomalyRadar.criticalCount} critical blocker(s) & ${anomalyRadar.warningCount} warning(s) across ${anomalyRadar.scannedCount} payroll rows`
                : `Zero anomalies across ${anomalyRadar.scannedCount} payroll rows for ${activeCycle}`}
            </div>
          </div>
          <ArrowRight className="w-4 h-4 shrink-0 opacity-75" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.('fnf', 'track1')}
          className={`text-left rounded-2xl border px-4 py-3 transition cursor-pointer flex items-center justify-between gap-3 ${
            fnfTwoClockSummary.wageBreached > 0 || fnfTwoClockSummary.gratuityBreached > 0
              ? 'border-rose-500/45 bg-rose-500/10 hover:bg-rose-500/15'
              : fnfTwoClockSummary.dueSoon > 0
              ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15'
              : `${card} hover:border-indigo-500/40`
          }`}
        >
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400">
              Exception Cockpit • 2-Clock F&amp;F Statutory SLA
            </div>
            <div className={`text-xs mt-0.5 ${muted}`}>
              {fnfTwoClockSummary.wageBreached > 0 || fnfTwoClockSummary.gratuityBreached > 0
                ? `${fnfTwoClockSummary.wageBreached} wage SLA breached • ${fnfTwoClockSummary.gratuityBreached} gratuity breached (${fnfTwoClockSummary.totalOpen} open)`
                : `${fnfTwoClockSummary.totalOpen} open F&F case(s) • ${fnfTwoClockSummary.dueSoon} due soon (2-day wage / 30-day gratuity)`}
            </div>
          </div>
          <ArrowRight className="w-4 h-4 shrink-0 opacity-75" />
        </button>
      </div>

      {/* TOP 4 EXECUTIVE KPI TILES */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Monthly Billing Run-Rate"
          value={compactInr(stats.billing)}
          sub={`${clients.length} client${clients.length === 1 ? '' : 's'} • ${confirmedAssociates.length} deployed (${preJoinCount} Pre-Join)`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Net Margin (After Funding)"
          value={`${funding.netMarginPctAfterFunding}%`}
          sub={`Gross ${funding.grossMarginPct}% − ${inr(funding.monthlyFundingCost)} (${funding.avgDsoDays}d DSO)`}
          accent={funding.netMarginAfterFunding >= 0 ? 'text-emerald-400' : 'text-rose-400'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Unbilled Revenue (WIP)"
          value={compactInr(wip.totalWip)}
          sub={`Pay ${compactInr(wip.unbilledPayroll)} • Rmb ${inr(wip.unbilledReimbursements)} • F&F ${inr(wip.unbilledFnf)}`}
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Compliance Health Score"
          value={`${health.score}%`}
          sub={`KYC ${health.kycReadyPct}% • MW/HRA ${health.wageCompliantPct}% • ${health.missingBankCount} Bank Gaps`}
          accent={health.score >= 85 ? 'text-emerald-400' : 'text-amber-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* INTERACTIVE 4-BUCKET COMPLIANCE HEALTH SCORE BREAKDOWN (35/35/20/10) */}
      <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-extrabold">
              Compliance Score Basis &amp; Pending Checklist ({health.score}%)
            </span>
            <span className={`text-[11px] font-mono ${muted}`}>
              35% KYC/Bank • 35% MW/HRA • 20% Filings • 10% CLRA/PO
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowHealthBreakdown((prev) => !prev)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr} text-emerald-400 hover:border-emerald-500`}
          >
            {showHealthBreakdown
              ? 'Hide Pending Items'
              : `Inspect Pending (${complianceBreakdown.totalPending})`}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => setShowHealthBreakdown(true)}
            className={`rounded-xl border p-3 text-left transition cursor-pointer ${bdr} hover:border-indigo-500/60`}
          >
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className={muted}>1. KYC &amp; Bank (35%)</span>
              <span className={complianceBreakdown.kycGaps.length > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                {complianceBreakdown.kycPct}%
              </span>
            </div>
            <div className="font-mono font-extrabold text-sm mt-0.5">
              {complianceBreakdown.kycGaps.length} Pending
            </div>
            <div className={`text-[10px] ${muted}`}>Missing PAN, UAN, Bank A/C or IFSC</div>
          </button>

          <button
            type="button"
            onClick={() => setShowHealthBreakdown(true)}
            className={`rounded-xl border p-3 text-left transition cursor-pointer ${bdr} hover:border-indigo-500/60`}
          >
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className={muted}>2. MW &amp; HRA (35%)</span>
              <span className={complianceBreakdown.wageGaps.length > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                {complianceBreakdown.wagePct}%
              </span>
            </div>
            <div className="font-mono font-extrabold text-sm mt-0.5">
              {complianceBreakdown.wageGaps.length} Shortfall(s)
            </div>
            <div className={`text-[10px] ${muted}`}>Below Min Wage, HRA or 50% Basic</div>
          </button>

          <button
            type="button"
            onClick={() => setShowHealthBreakdown(true)}
            className={`rounded-xl border p-3 text-left transition cursor-pointer ${bdr} hover:border-indigo-500/60`}
          >
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className={muted}>3. Statutory Filings (20%)</span>
              <span className={complianceBreakdown.pendingFilings.length > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                {complianceBreakdown.filingPct}%
              </span>
            </div>
            <div className="font-mono font-extrabold text-sm mt-0.5">
              {complianceBreakdown.pendingFilings.length} Unfiled
            </div>
            <div className={`text-[10px] ${muted}`}>EPF / ESIC / PT / TDS / LWF challans</div>
          </button>

          <button
            type="button"
            onClick={() => setShowHealthBreakdown(true)}
            className={`rounded-xl border p-3 text-left transition cursor-pointer ${bdr} hover:border-indigo-500/60`}
          >
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className={muted}>4. CLRA &amp; PO Hygiene (10%)</span>
              <span className={complianceBreakdown.expiringPoOrContracts.length > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                {complianceBreakdown.clraPoPct}%
              </span>
            </div>
            <div className="font-mono font-extrabold text-sm mt-0.5">
              {complianceBreakdown.expiringPoOrContracts.length} Expiring ≤ 60d
            </div>
            <div className={`text-[10px] ${muted}`}>Client POs, SOWs &amp; Associate contracts</div>
          </button>
        </div>

        {showHealthBreakdown && (
          <div className={`rounded-xl border p-3.5 grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs ${bdr}`}>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-bold text-amber-300">
                <span>KYC &amp; Bank Gaps ({complianceBreakdown.kycGaps.length})</span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('associates')}
                    className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline cursor-pointer"
                  >
                    Associate 360° <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {complianceBreakdown.kycGaps.length === 0 ? (
                <div className={`text-[11px] ${muted}`}>All active associates have PAN, UAN, Bank &amp; IFSC verified.</div>
              ) : (
                complianceBreakdown.kycGaps.slice(0, 6).map(({ asc, missing }) => (
                  <div key={asc.id} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">{asc.fullName} ({asc.empCode || asc.applicationRef})</span>
                    <span className="font-mono text-amber-300 shrink-0">Missing: {missing.join(', ')}</span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-bold text-rose-400">
                <span>Min Wage &amp; HRA Shortfalls ({complianceBreakdown.wageGaps.length})</span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('compliance', 'wages')}
                    className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline cursor-pointer"
                  >
                    Min Wages <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {complianceBreakdown.wageGaps.length === 0 ? (
                <div className={`text-[11px] ${muted}`}>Zero Minimum Wage, HRA, or 50% Basic shortfalls.</div>
              ) : (
                complianceBreakdown.wageGaps.slice(0, 6).map((w) => (
                  <div key={w.associateId} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">{w.fullName} ({w.empCode})</span>
                    <span className="font-mono text-rose-400 shrink-0">{w.issues.join(' • ')}</span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-bold text-cyan-400">
                <span>Pending Statutory Filings ({complianceBreakdown.pendingFilings.length})</span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('compliance', 'lwf_challans')}
                    className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline cursor-pointer"
                  >
                    Compliance Hub <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {complianceBreakdown.pendingFilings.length === 0 ? (
                <div className={`text-[11px] ${muted}`}>All statutory filings are marked Filed.</div>
              ) : (
                complianceBreakdown.pendingFilings.slice(0, 6).map((c) => (
                  <div key={c.id} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">{c.act} ({c.jurisdiction})</span>
                    <span className="font-mono text-cyan-300 shrink-0">Due {c.dueDate} • {c.status}</span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-bold text-indigo-400">
                <span>CLRA Sites, POs &amp; Contracts ≤ 60d ({complianceBreakdown.expiringPoOrContracts.length})</span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('clients')}
                    className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline cursor-pointer"
                  >
                    Client 360° <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {complianceBreakdown.expiringPoOrContracts.length === 0 ? (
                <div className={`text-[11px] ${muted}`}>No POs or contracts expiring within 60 days.</div>
              ) : (
                complianceBreakdown.expiringPoOrContracts.slice(0, 6).map((ex) => (
                  <div key={ex.id} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">[{ex.kind}] {ex.title}</span>
                    <span className="font-mono text-amber-300 shrink-0">{ex.daysRemaining}d ({ex.expiryDate})</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* UNIFIED "NEEDS ACTION TODAY" MORNING TRIAGE INBOX */}
      {(clients.length > 0 || associates.length > 0) && (
        <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-2.5 w-2.5 rounded-full ${
                  needsActionToday.totalItems > 0 ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
                }`}
              />
              <h2 className="text-sm font-extrabold">
                Needs Action Today ({needsActionToday.totalItems})
              </h2>
              <span className={`text-[11px] hidden sm:inline ${muted}`}>
                Click any tile below to see exact pending approvals &amp; jump straight to the module
              </span>
            </div>
            {needsActionToday.totalItems > 0 && (
              <button
                type="button"
                onClick={() =>
                  setActiveInboxBucket((prev) => (prev === 'none' ? 'all' : 'none'))
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr} text-indigo-400 hover:border-indigo-500`}
              >
                {activeInboxBucket === 'none' ? 'Inspect All Pending' : 'Hide Breakdown'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() =>
                setActiveInboxBucket((prev) => (prev === 'approvals' ? 'none' : 'approvals'))
              }
              className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                activeInboxBucket === 'approvals'
                  ? 'border-indigo-500 ring-2 ring-indigo-500/30 bg-indigo-500/10'
                  : needsActionToday.clientApprovalsTotal > 0
                  ? 'border-indigo-500/40 bg-indigo-500/5 hover:border-indigo-400'
                  : bdr
              }`}
            >
              <div className={`text-[10px] font-bold uppercase ${muted}`}>Client Approvals</div>
              <div className="text-lg font-extrabold font-mono text-indigo-400 mt-0.5">
                {needsActionToday.clientApprovalsTotal}
              </div>
              <div className={`text-[10px] mt-0.5 ${muted}`}>
                {needsActionToday.pendingProformas} Prof • {needsActionToday.pendingRevApprovals} Rev • {needsActionToday.pendingResigns} Exit • {needsActionToday.pendingTimesheets} TS
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveInboxBucket((prev) => (prev === 'kyc' ? 'none' : 'kyc'))
              }
              className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                activeInboxBucket === 'kyc'
                  ? 'border-amber-500 ring-2 ring-amber-500/30 bg-amber-500/10'
                  : needsActionToday.urgentPreJoiners.length > 0
                  ? 'border-amber-500/40 bg-amber-500/5 hover:border-amber-400'
                  : bdr
              }`}
            >
              <div className={`text-[10px] font-bold uppercase ${muted}`}>Pre-Joiners ≤3d KYC</div>
              <div className={`text-lg font-extrabold font-mono mt-0.5 ${needsActionToday.urgentPreJoiners.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {needsActionToday.urgentPreJoiners.length}
              </div>
              <div className={`text-[10px] mt-0.5 ${muted}`}>
                Missing PAN / Bank / IFSC
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveInboxBucket((prev) => (prev === 'neft' ? 'none' : 'neft'))
              }
              className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                activeInboxBucket === 'neft'
                  ? 'border-rose-500 ring-2 ring-rose-500/30 bg-rose-500/10'
                  : needsActionToday.bouncedNeftCount > 0
                  ? 'border-rose-500/40 bg-rose-500/5 hover:border-rose-400'
                  : bdr
              }`}
            >
              <div className={`text-[10px] font-bold uppercase ${muted}`}>Bounced NEFTs</div>
              <div className={`text-lg font-extrabold font-mono mt-0.5 ${needsActionToday.bouncedNeftCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {needsActionToday.bouncedNeftCount}
              </div>
              <div className={`text-[10px] mt-0.5 ${muted}`}>
                Awaiting Batch 2 retry ({activeCycle})
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveInboxBucket((prev) => (prev === 'expiries' ? 'none' : 'expiries'))
              }
              className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                activeInboxBucket === 'expiries'
                  ? 'border-amber-500 ring-2 ring-amber-500/30 bg-amber-500/10'
                  : needsActionToday.expiring30d.length > 0
                  ? 'border-amber-500/40 bg-amber-500/5 hover:border-amber-400'
                  : bdr
              }`}
            >
              <div className={`text-[10px] font-bold uppercase ${muted}`}>Expiries ≤30 Days</div>
              <div className={`text-lg font-extrabold font-mono mt-0.5 ${needsActionToday.expiring30d.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {needsActionToday.expiring30d.length}
              </div>
              <div className={`text-[10px] mt-0.5 ${muted}`}>
                Client POs &amp; Associate Contracts
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveInboxBucket((prev) => (prev === 'challans' ? 'none' : 'challans'))
              }
              className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                activeInboxBucket === 'challans'
                  ? 'border-rose-500 ring-2 ring-rose-500/30 bg-rose-500/10'
                  : needsActionToday.dueChallans7d.length > 0
                  ? 'border-rose-500/40 bg-rose-500/5 hover:border-rose-400'
                  : bdr
              }`}
            >
              <div className={`text-[10px] font-bold uppercase ${muted}`}>Challans Due ≤7d</div>
              <div className={`text-lg font-extrabold font-mono mt-0.5 ${needsActionToday.dueChallans7d.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {needsActionToday.dueChallans7d.length}
              </div>
              <div className={`text-[10px] mt-0.5 ${muted}`}>
                EPF / ESIC / PT / TDS / LWF
              </div>
            </button>
          </div>

          {/* ITEMIZED DRILL-DOWN DRAWER */}
          {activeInboxBucket !== 'none' && (
            <div className={`rounded-xl border p-3.5 space-y-2.5 text-xs max-h-72 overflow-y-auto ${bdr}`}>
              {/* 1. PENDING CLIENT APPROVALS (EXACT LIST) */}
              {(activeInboxBucket === 'all' || activeInboxBucket === 'approvals') && (
                <>
                  {needsActionToday.clientApprovalsTotal === 0 && activeInboxBucket === 'approvals' && (
                    <div className={`text-center py-2 ${muted}`}>Zero pending client approvals right now.</div>
                  )}
                  {needsActionToday.pendingProformaList.map((inv) => (
                    <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-indigo-400">[Proforma Approval]</strong>{' '}
                        <span className="font-mono font-bold">{inv.invoiceNo}</span> — {inv.clientName} ({inv.billingMonth}, {inr(inv.totalAmount)})
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('billing')}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2 py-0.5 text-[10px] font-bold text-indigo-400 cursor-pointer"
                        >
                          Client Billing <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                  {needsActionToday.pendingRevList.map((rev) => (
                    <div key={rev.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-cyan-400">[Salary Revision Approval]</strong>{' '}
                        {rev.associateName} ({rev.empCode}) — {rev.clientName} (Bill +{inr(rev.billRateDelta)}/mo)
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('associates', 'salaries')}
                          className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 px-2 py-0.5 text-[10px] font-bold text-cyan-400 cursor-pointer"
                        >
                          Salary Revisions <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                  {needsActionToday.pendingResignList.map((res) => (
                    <div key={res.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-amber-400">[Exit / Resignation]</strong>{' '}
                        {res.associateName} ({res.empCode}) — {res.clientName} ({res.status}, LWD {res.proposedLwd})
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('fnf', 'resignations')}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-400 cursor-pointer"
                        >
                          Resignations <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                  {needsActionToday.pendingTimesheetsByClient.map((ts) => (
                    <div key={ts.clientId} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-violet-400">[Timesheet Approval]</strong>{' '}
                        {ts.clientName} — <strong>{ts.count}</strong> associate timesheet{ts.count === 1 ? '' : 's'} pending ({activeCycle})
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('payroll')}
                          className="inline-flex items-center gap-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 px-2 py-0.5 text-[10px] font-bold text-violet-400 cursor-pointer"
                        >
                          Payroll Engine <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}

              {/* 2. PRE-JOINER KYC GAPS */}
              {(activeInboxBucket === 'all' || activeInboxBucket === 'kyc') && (
                <>
                  {needsActionToday.urgentPreJoiners.length === 0 && activeInboxBucket === 'kyc' && (
                    <div className={`text-center py-2 ${muted}`}>All upcoming pre-joiners have complete KYC.</div>
                  )}
                  {needsActionToday.urgentPreJoiners.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-amber-400">[Pre-Joiner KYC]</strong> {p.fullName} ({p.applicationRef || 'Draft'}) — {p.clientName} • Missing: <strong className="text-rose-400">{p.missingKyc.join(', ')}</strong> (DOJ {p.joiningDate})
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('associates', 'prejoining')}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-400 cursor-pointer"
                        >
                          Pre-Joining <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}

              {/* 3. BOUNCED BANK NEFTs */}
              {(activeInboxBucket === 'all' || activeInboxBucket === 'neft') && (
                <>
                  {needsActionToday.bouncedNeftList.length === 0 && activeInboxBucket === 'neft' && (
                    <div className={`text-center py-2 ${muted}`}>No bounced NEFT payouts in {activeCycle}.</div>
                  )}
                  {needsActionToday.bouncedNeftList.map((b, idx) => (
                    <div key={`${b.empCode}-${idx}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-rose-400">[Bounced NEFT]</strong> {b.associateName} ({b.empCode}) — {inr(b.amount)} • {b.reason}
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('bank_recon')}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10px] font-bold text-rose-400 cursor-pointer"
                        >
                          Bank Reconciliation <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}

              {/* 4. EXPIRIES <= 30 DAYS */}
              {(activeInboxBucket === 'all' || activeInboxBucket === 'expiries') && (
                <>
                  {needsActionToday.expiring30d.length === 0 && activeInboxBucket === 'expiries' && (
                    <div className={`text-center py-2 ${muted}`}>Zero POs or contracts expiring in the next 30 days.</div>
                  )}
                  {needsActionToday.expiring30d.map((ex) => (
                    <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-amber-300">[{ex.kind}]</strong> {ex.title} — {ex.clientName} ({ex.daysRemaining < 0 ? `Expired ${Math.abs(ex.daysRemaining)}d ago` : `${ex.daysRemaining}d left`})
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate(
                              ex.kind === 'Client PO / SOW' ? 'clients' : 'associates',
                              ex.kind === 'Client PO / SOW' ? undefined : 'extensions'
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-300 cursor-pointer"
                        >
                          {ex.kind === 'Client PO / SOW' ? 'Client 360°' : 'Associate 360°'} <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}

              {/* 5. STATUTORY CHALLANS DUE <= 7 DAYS */}
              {(activeInboxBucket === 'all' || activeInboxBucket === 'challans') && (
                <>
                  {needsActionToday.dueChallans7d.length === 0 && activeInboxBucket === 'challans' && (
                    <div className={`text-center py-2 ${muted}`}>No statutory challans due within 7 days.</div>
                  )}
                  {needsActionToday.dueChallans7d.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-rose-400">[Challan Due]</strong> {c.act} ({c.jurisdiction}) — Due {c.dueDate}
                      </span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('compliance', 'lwf_challans')}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10px] font-bold text-rose-400 cursor-pointer"
                        >
                          LWF &amp; Challans <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {clients.length === 0 && confirmedAssociates.length === 0 ? (
        <div className={`rounded-2xl border border-dashed p-12 text-center space-y-2.5 ${card}`}>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="text-base font-extrabold">Clean Apxio Control Tower Ready</div>
          <p className={`text-xs max-w-md mx-auto ${muted}`}>
            Onboard your first client in <strong>Client 360°</strong> and confirm associates in{' '}
            <strong>ATS / Associate 360°</strong>. Live 6-month Billing vs. CTC, Funding-Cost Margin,
            Unbilled WIP, and Expiry Radar will populate here automatically.
          </p>
        </div>
      ) : (
        <>
          {/* ROW 2: INTERACTIVE 6-MONTH ANALYTICS + WORKING CAPITAL / TOP CLIENTS */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-4 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-indigo-400" />
                  {chartMetric === 'bill_ctc'
                    ? 'Live 6-Month Billing vs. Employer CTC'
                    : chartMetric === 'spread'
                    ? 'Live 6-Month Gross Staffing Spread (₹)'
                    : chartMetric === 'headcount'
                    ? 'Live 6-Month Billable Headcount'
                    : 'Live 6-Month Statutory Outflow (EPF/ESIC/PT/LWF/TDS)'}
                </h2>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['bill_ctc', 'Billing vs CTC'],
                      ['spread', 'Spread ₹'],
                      ['headcount', 'Headcount'],
                      ['statutory', 'Statutory'],
                    ] as const
                  ).map(([mKey, mLbl]) => (
                    <button
                      key={mKey}
                      type="button"
                      onClick={() => setChartMetric(mKey)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold cursor-pointer transition ${
                        chartMetric === mKey
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : `border ${bdr} ${muted} hover:text-indigo-400`
                      }`}
                    >
                      {mLbl}
                    </button>
                  ))}
                </div>
              </div>

              {liveTrajectory.every((t) => t.bill === 0 && t.ctc === 0) ? (
                <div className={`h-44 flex items-center justify-center text-xs ${muted}`}>
                  Confirm Day-1 joiners in Associate 360° to visualize your live 6-month trend.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-6 gap-2.5 items-end h-44">
                    {liveTrajectory.map((t) => {
                      const isSelected = activeTrajectoryPoint?.cycle === t.cycle;
                      const billH = t.bill > 0 ? Math.max(6, Math.round((t.bill / peakChartValue) * 100)) : 2;
                      const ctcH = t.ctc > 0 ? Math.max(6, Math.round((t.ctc / peakChartValue) * 100)) : 2;
                      const singleVal =
                        chartMetric === 'spread'
                          ? t.spread
                          : chartMetric === 'headcount'
                          ? t.headcount
                          : t.statutory;
                      const singleH =
                        singleVal > 0 ? Math.max(6, Math.round((singleVal / peakChartValue) * 100)) : 2;
                      const singleColor =
                        chartMetric === 'spread'
                          ? 'bg-emerald-500'
                          : chartMetric === 'headcount'
                          ? 'bg-cyan-500'
                          : 'bg-amber-500';
                      return (
                        <button
                          key={t.cycle}
                          type="button"
                          onClick={() => setSelectedCycleBar(t.cycle)}
                          className={`flex flex-col items-center gap-1.5 h-full justify-end rounded-xl px-1.5 py-1.5 transition cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-500/10 ring-1 ring-indigo-500/50'
                              : 'hover:bg-indigo-500/5'
                          }`}
                          title={`Click to inspect ${t.cycle} stats`}
                        >
                          <div className="text-[9px] font-mono font-bold opacity-80 truncate max-w-full apx-tabular">
                            {chartMetric === 'bill_ctc'
                              ? t.bill > 0
                                ? compactInr(t.bill)
                                : '—'
                              : chartMetric === 'headcount'
                              ? t.headcount > 0
                                ? `${t.headcount}`
                                : '—'
                              : singleVal > 0
                              ? compactInr(singleVal)
                              : '—'}
                          </div>
                          <div className="flex items-end gap-1.5 h-28">
                            {chartMetric === 'bill_ctc' ? (
                              <>
                                <div
                                  className="w-4 rounded-t bg-indigo-500 transition-all"
                                  style={{ height: `${billH}%` }}
                                />
                                <div
                                  className="w-4 rounded-t bg-emerald-500 transition-all"
                                  style={{ height: `${ctcH}%` }}
                                />
                              </>
                            ) : (
                              <div
                                className={`w-7 rounded-t transition-all ${singleColor}`}
                                style={{ height: `${singleH}%` }}
                              />
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-bold ${
                              isSelected ? 'text-indigo-400' : muted
                            }`}
                          >
                            {t.month}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {activeTrajectoryPoint && (
                    <div className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
                      <div className="font-bold text-indigo-400">
                        {activeTrajectoryPoint.cycle} Snapshot
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] apx-tabular">
                        <span>
                          <span className={`font-sans ${muted}`}>Billing: </span>
                          <strong>{inr(activeTrajectoryPoint.bill)}</strong>
                        </span>
                        <span>
                          <span className={`font-sans ${muted}`}>CTC: </span>
                          <strong>{inr(activeTrajectoryPoint.ctc)}</strong>
                        </span>
                        <span>
                          <span className={`font-sans ${muted}`}>Spread: </span>
                          <strong className="text-emerald-400">
                            {inr(activeTrajectoryPoint.spread)} ({activeTrajectoryPoint.marginPct}%)
                          </strong>
                        </span>
                        <span>
                          <span className={`font-sans ${muted}`}>HC: </span>
                          <strong className="text-cyan-400">{activeTrajectoryPoint.headcount}</strong>
                        </span>
                        <span>
                          <span className={`font-sans ${muted}`}>Statutory: </span>
                          <strong className="text-amber-400">{inr(activeTrajectoryPoint.statutory)}</strong>
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Interactive Funding-Cost Margin / Top Clients Panel */}
            <div className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border p-0.5 text-[10px] font-bold border-inherit">
                  <button
                    type="button"
                    onClick={() => setMarginView('margin_wip')}
                    className={`rounded-lg px-2 py-1 cursor-pointer ${
                      marginView === 'margin_wip' ? 'bg-emerald-600 text-white' : muted
                    }`}
                  >
                    Margin &amp; WIP
                  </button>
                  <button
                    type="button"
                    onClick={() => setMarginView('top_clients')}
                    className={`rounded-lg px-2 py-1 cursor-pointer ${
                      marginView === 'top_clients' ? 'bg-indigo-600 text-white' : muted
                    }`}
                  >
                    Top Clients ({topClientMargins.length})
                  </button>
                </div>
                {marginView === 'margin_wip' && (
                  <label className="inline-flex items-center gap-1 text-[10px]">
                    <span className={muted}>OD %:</span>
                    <NumberInput
                      min={0}
                      max={24}
                      step={0.5}
                      value={fundingRatePct}
                      onValueChange={(__num) => setFundingRatePct(Math.max(0, __num || 0))}
                      className={`w-14 rounded-lg border px-1.5 py-0.5 font-mono text-center font-bold ${inp}`}
                    />
                  </label>
                )}
              </div>

              {marginView === 'margin_wip' ? (
                <>
                  <div className={`rounded-xl border p-3 space-y-1.5 text-xs font-mono apx-tabular ${bdr}`}>
                    <div className="flex justify-between">
                      <span className={`font-sans ${muted}`}>Gross Staffing Spread</span>
                      <strong className="text-indigo-400">
                        {inr(funding.grossMarginAmount)} ({funding.grossMarginPct}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className={`font-sans ${muted}`}>
                        Working Capital Cost ({funding.avgDsoDays}d @ {fundingRatePct}%)
                      </span>
                      <strong className="text-rose-400">-{inr(funding.monthlyFundingCost)}</strong>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-inherit font-extrabold">
                      <span className="font-sans flex items-center gap-1">
                        <Wallet className="w-3.5 h-3.5 text-emerald-400" /> True Net Profit
                      </span>
                      <span className={funding.netMarginAfterFunding >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {inr(funding.netMarginAfterFunding)} ({funding.netMarginPctAfterFunding}%)
                      </span>
                    </div>
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 text-xs ${bdr}`}>
                    <div className="font-bold text-cyan-400">Unbilled Revenue (WIP — {activeCycle})</div>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('billing')}
                      className="w-full flex justify-between font-mono text-[11px] hover:text-indigo-400 cursor-pointer apx-tabular"
                    >
                      <span className={`font-sans ${muted}`}>Unbilled Payroll ({wip.unbilledPayrollClients} cli)</span>
                      <strong>{inr(wip.unbilledPayroll)} →</strong>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('reimbursements')}
                      className="w-full flex justify-between font-mono text-[11px] hover:text-indigo-400 cursor-pointer apx-tabular"
                    >
                      <span className={`font-sans ${muted}`}>Billable Claims ({wip.unbilledReimbCount})</span>
                      <strong>{inr(wip.unbilledReimbursements)} →</strong>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('fnf')}
                      className="w-full flex justify-between font-mono text-[11px] hover:text-indigo-400 cursor-pointer apx-tabular"
                    >
                      <span className={`font-sans ${muted}`}>Unbilled F&amp;F ({wip.unbilledFnfCount})</span>
                      <strong>{inr(wip.unbilledFnf)} →</strong>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1 text-xs">
                  {topClientMargins.length === 0 ? (
                    <div className={`py-6 text-center ${muted}`}>No active client billing yet.</div>
                  ) : (
                    topClientMargins.slice(0, 6).map((cm) => {
                      const pct = cm.billing > 0 ? ((cm.margin / cm.billing) * 100).toFixed(1) : '0.0';
                      return (
                        <button
                          key={cm.clientId}
                          type="button"
                          onClick={() => onNavigate?.('clients')}
                          className={`w-full text-left rounded-xl border px-3 py-2 hover:border-indigo-500/50 transition cursor-pointer ${bdr}`}
                        >
                          <div className="flex items-center justify-between gap-2 font-bold">
                            <span className="truncate">{cm.name}</span>
                            <span className="font-mono text-emerald-400 apx-tabular shrink-0">
                              {inr(cm.margin)} ({pct}%)
                            </span>
                          </div>
                          <div className={`text-[10px] font-mono mt-0.5 flex justify-between ${muted}`}>
                            <span>{cm.hc} Active HC</span>
                            <span>Bill: {inr(cm.billing)}</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ROW 3: INTERACTIVE EXPIRY RADAR + HIRING/ATTRITION FUNNEL + MULTI-DIMENSION FOOTPRINT */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* 30/60/90-Day Contract & PO Expiry Radar */}
            {(() => {
              const filteredExpiry =
                radarKindFilter === 'ALL'
                  ? expiryItems
                  : expiryItems.filter((i) => i.kind === radarKindFilter);
              return (
                <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-3 ${card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-extrabold flex items-center gap-1.5 text-amber-400">
                      <Clock className="w-4 h-4" /> Contract &amp; Client PO Expiry Radar ({filteredExpiry.length})
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="flex gap-1">
                        {(
                          [
                            ['ALL', 'All'],
                            ['Client PO / SOW', 'POs'],
                            ['Associate Contract', 'Contracts'],
                          ] as const
                        ).map(([k, lbl]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setRadarKindFilter(k)}
                            className={`rounded-lg px-2 py-1 text-[10px] font-bold cursor-pointer ${
                              radarKindFilter === k ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-1">
                        {([30, 60, 90] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setRadarDays(d)}
                            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                              radarDays === d ? 'bg-amber-600 text-white' : `border ${bdr} ${muted}`
                            }`}
                          >
                            ≤ {d} Days
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {filteredExpiry.length === 0 ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-center text-xs text-emerald-400 font-semibold flex items-center justify-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      Zero {radarKindFilter === 'ALL' ? 'associate contracts or Client POs' : radarKindFilter.toLowerCase() + 's'} expiring within the next {radarDays} days.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {filteredExpiry.slice(0, 10).map((item) => {
                        const urgent = item.daysRemaining <= 15;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              onNavigate?.(item.kind === 'Client PO / SOW' ? 'clients' : 'associates')
                            }
                            className={`w-full text-left flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition hover:border-indigo-500/50 cursor-pointer ${
                              urgent ? 'border-rose-500/40 bg-rose-500/5' : bdr
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                    item.kind === 'Client PO / SOW'
                                      ? 'bg-cyan-500/15 text-cyan-300'
                                      : 'bg-indigo-500/15 text-indigo-300'
                                  }`}
                                >
                                  {item.kind}
                                </span>
                                <span className="font-bold truncate">{item.title}</span>
                              </div>
                              <div className={`text-[10px] truncate ${muted}`}>
                                {item.clientName} • {item.subtitle}
                              </div>
                            </div>
                            <div className="text-right font-mono shrink-0">
                              <div className={urgent ? 'text-rose-400 font-extrabold' : 'text-amber-400 font-bold'}>
                                {item.daysRemaining < 0
                                  ? `Expired ${Math.abs(item.daysRemaining)}d ago`
                                  : `${item.daysRemaining}d left`}
                              </div>
                              <div className={`text-[10px] ${muted}`}>{item.expiryDate}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Interactive Hiring vs Attrition Funnel & Multi-Dimension Workforce Footprint */}
            <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
              <div className="space-y-2">
                <h2 className="text-sm font-extrabold flex items-center gap-1.5 text-indigo-400">
                  <Users className="w-4 h-4" /> Hiring vs. Attrition Funnel
                </h2>
                <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('ats')}
                    className={`text-left rounded-xl border p-2.5 hover:border-indigo-500/50 transition cursor-pointer ${bdr}`}
                  >
                    <div className={`font-sans text-[10px] ${muted}`}>ATS Pipeline →</div>
                    <div className="font-extrabold text-indigo-400">
                      {funnel.screening + funnel.interview + funnel.offered} Active
                    </div>
                    <div className={`font-sans text-[9px] ${muted}`}>
                      {funnel.offered} Offered • {funnel.dropped} Drop
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('fnf')}
                    className={`text-left rounded-xl border p-2.5 hover:border-emerald-500/50 transition cursor-pointer ${bdr}`}
                  >
                    <div className={`font-sans text-[10px] ${muted}`}>Join vs. Exit →</div>
                    <div className="font-extrabold text-emerald-400">
                      +{funnel.joined} / -{funnel.exitedCount}
                    </div>
                    <div className={`font-sans text-[9px] ${muted}`}>
                      Offer→Join: {funnel.offerToJoinPct}%
                    </div>
                  </button>
                </div>
              </div>

              <div className={`pt-3 border-t space-y-2.5 ${bdr}`}>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-cyan-400">
                    <ShieldCheck className="w-3.5 h-3.5" /> Workforce Footprint
                  </span>
                  <span className={`font-mono text-[10px] ${muted}`}>
                    Src {sourcingCount} • Trf {transferCount}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['state', 'State'],
                      ['client', 'Client'],
                      ['category', 'Category'],
                      ['status', 'Status'],
                    ] as const
                  ).map(([dKey, dLbl]) => (
                    <button
                      key={dKey}
                      type="button"
                      onClick={() => {
                        setFootprintDim(dKey);
                        setSelectedFootprintKey(null);
                      }}
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                        footprintDim === dKey
                          ? 'bg-indigo-600 text-white'
                          : `border ${bdr} ${muted} hover:text-cyan-400`
                      }`}
                    >
                      {dLbl}
                    </button>
                  ))}
                  {footprintRows.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllFootprint((v) => !v)}
                      className={`ml-auto text-[10px] font-bold text-indigo-400 hover:underline cursor-pointer`}
                    >
                      {showAllFootprint ? 'Top 5' : `All (${footprintRows.length})`}
                    </button>
                  )}
                </div>

                {footprintRows.length === 0 ? (
                  <div className={`text-xs ${muted}`}>No confirmed deployments yet.</div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {(showAllFootprint ? footprintRows : footprintRows.slice(0, 5)).map((row) => {
                      const pct =
                        confirmedAssociates.length > 0
                          ? Math.round((row.count / confirmedAssociates.length) * 100)
                          : 0;
                      const isSel = selectedFootprintKey === row.key;
                      return (
                        <button
                          key={row.key}
                          type="button"
                          onClick={() =>
                            setSelectedFootprintKey((prev) => (prev === row.key ? null : row.key))
                          }
                          className={`w-full text-left rounded-lg px-2 py-1 text-xs transition cursor-pointer ${
                            isSel ? 'bg-cyan-500/10 ring-1 ring-cyan-500/40' : 'hover:bg-indigo-500/5'
                          }`}
                        >
                          <div className="flex justify-between font-semibold mb-0.5 gap-2">
                            <span className="truncate">{row.key}</span>
                            <span className="font-mono shrink-0 apx-tabular">
                              {row.count} <span className={`text-[10px] ${muted}`}>({pct}%)</span>
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-800/40 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {isSel && (
                            <div className={`mt-1 flex items-center justify-between text-[10px] font-mono ${muted}`}>
                              <span>Monthly Billing: {inr(row.billing)}</span>
                              {onNavigate && (
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onNavigate('associates');
                                  }}
                                  className="font-sans font-bold text-indigo-400 hover:underline"
                                >
                                  Open Roster →
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
};
