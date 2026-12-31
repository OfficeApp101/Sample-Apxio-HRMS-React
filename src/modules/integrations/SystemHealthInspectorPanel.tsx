import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, Wrench } from 'lucide-react';
import type { NavSection } from '../../types/hrms.types';
import { sumStructure } from '../../engine/formatters';
import { scanPayrollAnomalies } from '../../engine/anomalyRadar.engine';
import { computeAssociateLeaveLedger } from '../../engine/leaveLedger.engine';
import { useLeaveRequests } from '../../services/approvals.store';
import { useAttendanceRegularizations } from '../../services/attendance.store';
import { useMasterRules } from '../../services/masterRules.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

export interface SystemHealthFinding {
  id: string;
  severity: 'critical' | 'warning';
  category: string;
  title: string;
  detail: string;
  fixNav: NavSection;
}

export interface SystemHealthInspectorPanelProps {
  dark: boolean;
  onNavigate?: (section: NavSection) => void;
}

export const SystemHealthInspectorPanel: React.FC<SystemHealthInspectorPanelProps> = ({
  dark,
  onNavigate,
}) => {
  const { activeCycle, clients, associates, payrollRows, leavesMap, minWagesConfig } = useWorkspace();
  const { regularizations } = useAttendanceRegularizations();
  const { requests: leaveApplications } = useLeaveRequests();
  const { rules } = useMasterRules();
  const { bdr, muted } = getThemeClasses(dark);

  const findings = useMemo<SystemHealthFinding[]>(() => {
    const out: SystemHealthFinding[] = [];
    const clientIds = new Set(clients.map((c) => c.id));

    // 1. Broken client references on confirmed associates
    associates
      .filter((a) => a.status !== 'Pre-Joining' && a.clientId !== 'INTERNAL' && !clientIds.has(a.clientId))
      .forEach((a) => {
        out.push({
          id: `hlth-ref-${a.id}`,
          severity: 'critical',
          category: 'Linkage Integrity',
          title: `Orphaned Client Reference — ${a.fullName} (${a.empCode})`,
          detail: `Points to missing Client ID "${a.clientId}". Re-map in Associate 360°.`,
          fixNav: 'associates',
        });
      });

    // 2. Gross != Sum of Salary Components mismatch
    associates
      .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
      .forEach((a) => {
        const compSum = sumStructure(a.salaryStructure);
        if (Math.abs(compSum - a.monthlyGross) > 10) {
          out.push({
            id: `hlth-gross-${a.id}`,
            severity: 'warning',
            category: 'Salary Parity',
            title: `Gross ≠ Component Sum — ${a.fullName} (${a.empCode})`,
            detail: `Stored Gross ₹${a.monthlyGross.toLocaleString('en-IN')} vs Components ₹${compSum.toLocaleString('en-IN')}.`,
            fixNav: 'associates',
          });
        }
      });

    // 3. Missing state Minimum Wage or LWF coverage for active states
    const activeStates = new Set(associates.map((a) => a.state));
    activeStates.forEach((st) => {
      if (!minWagesConfig.table[st]) {
        out.push({
          id: `hlth-mw-${st}`,
          severity: 'warning',
          category: 'Master Rules',
          title: `Missing Minimum Wage Table — ${st}`,
          detail: `Active associates exist in ${st} without a configured Minimum Wage floor.`,
          fixNav: 'integrations',
        });
      }
    });

    if (rules.lwfJurisdictionRules.filter((r) => r.status === 'ACTIVE').length === 0) {
      out.push({
        id: 'hlth-lwf-empty',
        severity: 'warning',
        category: 'Master Rules',
        title: 'No Active LWF Jurisdiction Rules',
        detail: 'Configure at least one ACTIVE State LWF rule under 2026 Labour Codes & LWF.',
        fixNav: 'integrations',
      });
    }

    // 4. Payroll Anomaly Radar findings (dup bank, negative net, missing KYC, unapproved regs)
    const radar = scanPayrollAnomalies({
      cycle: activeCycle,
      currentRows: payrollRows,
      associates,
      regularizations,
    });
    radar.findings.forEach((rf) => {
      out.push({
        id: rf.id,
        severity: rf.severity === 'critical' ? 'critical' : 'warning',
        category: 'Payroll Radar',
        title: `${rf.fullName} (${rf.empCode}) — ${rf.code.replace(/_/g, ' ')}`,
        detail: rf.message,
        fixNav: rf.fixNav ?? 'payroll',
      });
    });

    // 5. Leave Ledger Drift Check (leavesMap vs Approved Leave Applications)
    const clientById = new Map(clients.map((c) => [c.id, c]));
    associates
      .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
      .forEach((a) => {
        const cliPolicy = clientById.get(a.clientId)?.leavePolicy ?? {
          casualLeaves: 8,
          sickLeaves: 7,
          earnedLeaves: 15,
        };
        const ledger = computeAssociateLeaveLedger({
          associateId: a.id,
          policy: cliPolicy,
          leaveRecord: leavesMap[a.id],
          applications: leaveApplications,
        });
        if (ledger.hasDrift) {
          out.push({
            id: `hlth-leave-drift-${a.id}`,
            severity: 'warning',
            category: 'Leave Ledger',
            title: `Leave Balance Drift — ${a.fullName} (${a.empCode})`,
            detail: `Recorded used days differ from approved applications (CL drift ${ledger.cl.driftDays}d, SL ${ledger.sl.driftDays}d, EL ${ledger.el.driftDays}d).`,
            fixNav: 'payroll',
          });
        }
      });

    return out;
  }, [activeCycle, clients, associates, payrollRows, leavesMap, leaveApplications, minWagesConfig.table, rules.lwfJurisdictionRules, regularizations]);

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;

  return (
    <div className="space-y-3 text-xs">
      <div className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
        <div className="flex items-center gap-2">
          <ShieldCheck className={`w-4 h-4 ${criticalCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`} />
          <div>
            <div className="font-extrabold">
              System Health &amp; Linkage Inspector ({activeCycle})
            </div>
            <div className={`text-[10px] ${muted}`}>
              Scans broken client refs, Gross≠component parity, duplicate bank accounts, missing KYC, and unapproved regularizations.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] font-bold">
          <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-rose-400">
            {criticalCount} Critical
          </span>
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-amber-300">
            {warningCount} Warning
          </span>
        </div>
      </div>

      {findings.length === 0 ? (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center text-emerald-300 font-semibold flex items-center justify-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          All linkage, salary parity, KYC, and statutory rule checks passed with 0 issues.
        </div>
      ) : (
        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {findings.map((f) => (
            <div
              key={f.id}
              className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                f.severity === 'critical'
                  ? 'border-rose-500/40 bg-rose-500/5'
                  : 'border-amber-500/35 bg-amber-500/5'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 font-bold">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      f.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'
                    }`}
                  />
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] uppercase text-indigo-300">
                    {f.category}
                  </span>
                  <span className="truncate">{f.title}</span>
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>{f.detail}</div>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate(f.fixNav)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer shrink-0"
                >
                  <Wrench className="w-3 h-3" /> Fix →
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
