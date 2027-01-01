// ============================================================================
// Apxio HRMS — Pre-Payroll Exception Gate & Anomaly Radar Modal (Phase F4)
// Company: Apxio PeopleTech Pvt Ltd
// Extracted from PayrollEngineView.tsx for modular governance & maintainability.
// ============================================================================

import React from 'react';
import { AlertTriangle, CheckCircle2, Flag, Lock } from 'lucide-react';
import type {
  Associate,
  ClientAccount,
  PayrollCycle,
  PayrollExceptionItem,
  PayrollRow,
} from '../../types/hrms.types';
import { scanPayrollAnomalies } from '../../engine/anomalyRadar.engine';
import type { AttendanceRegularizationRequest } from '../../services/attendance.store';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export interface PrePayrollExceptionGateModalProps {
  dark: boolean;
  activeCycle: PayrollCycle;
  targetClientId: string;
  allowOverride: boolean;
  clients: ClientAccount[];
  associates: Associate[];
  enrichedPayrollRows: PayrollRow[];
  regularizations: AttendanceRegularizationRequest[];
  report: {
    blockers: PayrollExceptionItem[];
    warnings: PayrollExceptionItem[];
    items: PayrollExceptionItem[];
  };
  canLockPayroll: boolean;
  canRaiseFlags: boolean;
  onToggleOverride: (next: boolean) => void;
  onFlagItem: (item: PayrollExceptionItem) => void;
  onConfirmLock: (targetClient: ClientAccount | undefined, allowOverride: boolean) => void;
  onClose: () => void;
}

export const PrePayrollExceptionGateModal: React.FC<PrePayrollExceptionGateModalProps> = ({
  dark,
  activeCycle,
  targetClientId,
  allowOverride,
  clients,
  associates,
  enrichedPayrollRows,
  regularizations,
  report,
  canLockPayroll,
  canRaiseFlags,
  onToggleOverride,
  onFlagItem,
  onConfirmLock,
  onClose,
}) => {
  const { bdr, muted } = getThemeClasses(dark);
  const targetCli = clients.find((c) => c.id === targetClientId);
  const label = targetCli ? targetCli.name : `All Clients (${activeCycle})`;
  const scopedRows = targetCli
    ? enrichedPayrollRows.filter((r) => r.clientName === targetCli.name)
    : enrichedPayrollRows;
  const scopedAssociates = targetCli
    ? associates.filter((a) => a.clientId === targetCli.id)
    : associates;
  const anomalyReport = scanPayrollAnomalies({
    cycle: activeCycle,
    currentRows: scopedRows,
    associates: scopedAssociates,
    regularizations,
  });
  const hasBlockers = report.blockers.length > 0 || anomalyReport.criticalCount > 0;

  return (
    <Modal
      title={`Pre-Payroll Exception Gate — ${label}`}
      subtitle="Automated zero-error scan before locking payroll, posting Advance EMIs & settling With-Payroll reimbursements"
      onClose={onClose}
      dark={dark}
      maxW="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
            <div className="text-[10px] font-bold uppercase text-rose-300">Red Blockers</div>
            <div className="font-mono text-xl font-extrabold text-rose-400 mt-0.5">
              {report.blockers.length}
            </div>
            <div className="text-[10px] text-rose-200">Bank A/C, 12-Digit UAN, F&amp;F Double-Pay</div>
          </div>
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
            <div className="text-[10px] font-bold uppercase text-amber-300">Amber Warnings</div>
            <div className="font-mono text-xl font-extrabold text-amber-400 mt-0.5">
              {report.warnings.length}
            </div>
            <div className="text-[10px] text-amber-200">Timesheet, Min Wage, HRA, Margin &amp; Variance</div>
          </div>
        </div>

        {/* Pre-Lock Payroll Anomaly Radar Summary */}
        <div
          className={`rounded-xl border p-3 text-xs ${
            anomalyReport.criticalCount > 0
              ? 'border-rose-500/40 bg-rose-500/10'
              : anomalyReport.warningCount > 0
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-emerald-500/30 bg-emerald-500/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-bold">
            <span>Pre-Lock Anomaly Radar ({anomalyReport.scannedCount} rows scanned)</span>
            <span className="font-mono text-[11px]">
              {anomalyReport.criticalCount} Critical • {anomalyReport.warningCount} Warning
            </span>
          </div>
          {anomalyReport.findings.length > 0 ? (
            <ul className="mt-2 space-y-1 text-[11px] opacity-90">
              {anomalyReport.findings.slice(0, 4).map((f) => (
                <li key={f.id}>
                  <span className="font-bold">{f.empCode}</span> ({f.fullName}): {f.message}
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1 text-[11px] text-emerald-300">
              No duplicate bank accounts, negative net pay, or unapproved regularizations detected.
            </div>
          )}
        </div>

        {report.items.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-300 font-bold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            100% Clean! Zero blockers and zero warnings detected for {label}. Ready to lock payroll.
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-2">
            {report.items.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border p-2.5 text-xs flex items-start justify-between gap-2 ${
                  item.severity === 'blocker'
                    ? 'border-rose-500/40 bg-rose-500/5'
                    : 'border-amber-500/30 bg-amber-500/5'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        item.severity === 'blocker' ? 'text-rose-400' : 'text-amber-400'
                      }`}
                    />
                    <span>
                      {item.fullName} <span className="font-mono text-indigo-400">({item.empCode})</span>
                    </span>
                    <span className={`text-[10px] font-normal ${muted}`}>• {item.clientName}</span>
                  </div>
                  <div className={muted}>{item.message}</div>
                </div>
                {canRaiseFlags && (
                  <button
                    type="button"
                    onClick={() => onFlagItem(item)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                  >
                    <Flag className="w-3 h-3" /> Flag
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Manual Override Fallback (Audited + Auto Flag) */}
        {hasBlockers && canLockPayroll && (
          <label className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={allowOverride}
              onChange={(e) => onToggleOverride(e.target.checked)}
            />
            <span>
              <strong>Manual Override Fallback:</strong> Proceed with Lock despite {report.blockers.length} Red Blocker(s). Automatically raises an Urgent Audit Flag in Support &amp; Escalations.
            </span>
          </label>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Close
          </button>
          {canLockPayroll && (
            <button
              type="button"
              disabled={hasBlockers && !allowOverride}
              onClick={() => onConfirmLock(targetCli, allowOverride)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 font-bold text-white ${
                hasBlockers && !allowOverride
                  ? 'bg-slate-700 opacity-45 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              {targetCli ? `Confirm & Lock ${targetCli.name.split(' ')[0]}` : `Confirm & Lock ${activeCycle}`}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
