// ============================================================================
// Apxio HRMS — Phase 8 Global Deadline Notification & Escalation Engine
// Aggregates role- & portal-scoped deadlines across Statutory Filings, DPDP
// (May 13, 2027 + 72h Breach SLA), 2-Working-Day F&F SLA, PO Expiry, and
// Overdue Client Invoices into prioritized Overdue / Critical / Upcoming alerts.
// ============================================================================
import type {
  ClientAccount,
  ClientInvoice,
  ComplianceFiling,
  FnfRecord,
  NavSection,
  PortalMode,
} from '../types/hrms.types';
import type { DpdpBreachIncident } from '../services/dpdpConsent.store';
import { DPDP_MILESTONE_ISO, computeBreachSlaStatus } from '../services/dpdpConsent.store';
import { getTodayIso } from '../config/statutory.config';

export type DeadlineSeverity = 'overdue' | 'critical' | 'upcoming';

export interface DeadlineAlertItem {
  id: string;
  category: 'Statutory' | 'DPDP' | 'F&F SLA' | 'Billing' | 'Client PO';
  severity: DeadlineSeverity;
  title: string;
  subtitle: string;
  dueDateIso: string;
  daysRemaining: number;
  targetNav: NavSection;
  snoozable: boolean;
}

const daysBetween = (fromIso: string, toIso: string): number => {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.floor((b - a) / 86_400_000);
};

export const computeActiveDeadlines = (params: {
  portal: PortalMode;
  todayIso?: string;
  compliance: ComplianceFiling[];
  fnfs: FnfRecord[];
  clients: ClientAccount[];
  invoices: ClientInvoice[];
  breachIncidents?: DpdpBreachIncident[];
  snoozedIds?: Set<string>;
}): DeadlineAlertItem[] => {
  const {
    portal,
    todayIso = getTodayIso(),
    compliance,
    fnfs,
    clients,
    invoices,
    breachIncidents = [],
    snoozedIds = new Set<string>(),
  } = params;

  const alerts: DeadlineAlertItem[] = [];

  if (portal !== 'agency') return [];

  // 1. Open DPDP 72-Hour Data Breach Incidents (Non-snoozable critical alert)
  breachIncidents
    .filter((b) => b.status !== 'Closed' && !b.dpbReportedAtIso)
    .forEach((b) => {
      const sla = computeBreachSlaStatus(b.discoveredAtIso, `${todayIso}T12:00:00.000Z`);
      alerts.push({
        id: `dl-breach-${b.id}`,
        category: 'DPDP',
        severity: sla.isBreached ? 'overdue' : 'critical',
        title: `DPDP 72h Breach SLA: ${b.title}`,
        subtitle: sla.isBreached
          ? `OVERDUE by ${Math.abs(sla.remainingHours)}h — file DPB Rule 7 report immediately`
          : `${sla.remainingHours}h remaining to notify Data Protection Board`,
        dueDateIso: b.dpbDueAtIso.slice(0, 10),
        daysRemaining: Math.floor(sla.remainingHours / 24),
        targetNav: 'compliance',
        snoozable: false,
      });
    });

  // 2. Statutory Filings (Overdue or Due within 7 days)
  compliance
    .filter((c) => c.status !== 'Filed' && !c.paymentDate && c.dueDate)
    .forEach((c) => {
      const diff = daysBetween(todayIso, c.dueDate);
      if (diff <= 7) {
        alerts.push({
          id: `dl-comp-${c.id}`,
          category: 'Statutory',
          severity: diff < 0 ? 'overdue' : diff <= 2 ? 'critical' : 'upcoming',
          title: `${c.act} (${c.jurisdiction})`,
          subtitle: diff < 0 ? `Overdue by ${Math.abs(diff)}d (Due ${c.dueDate})` : `Due in ${diff}d (${c.dueDate})`,
          dueDateIso: c.dueDate,
          daysRemaining: diff,
          targetNav: 'compliance',
          snoozable: diff > 2,
        });
      }
    });

  // 3. 2-Working-Day F&F Wage Payout SLA (Code on Wages Sec. 17(2))
  fnfs
    .filter((f) => f.status !== 'Settled' && !f.earnedWagesSettled && f.fnfDueDate)
    .forEach((f) => {
      const diff = daysBetween(todayIso, f.fnfDueDate);
      if (diff <= 3) {
        alerts.push({
          id: `dl-fnf-${f.id}`,
          category: 'F&F SLA',
          severity: diff < 0 ? 'overdue' : diff <= 1 ? 'critical' : 'upcoming',
          title: `F&F 2-Day Wage SLA: ${f.fullName}`,
          subtitle: diff < 0 ? `SLA breached by ${Math.abs(diff)}d (Due ${f.fnfDueDate})` : `Track-1 wages due ${f.fnfDueDate}`,
          dueDateIso: f.fnfDueDate,
          daysRemaining: diff,
          targetNav: 'fnf',
          snoozable: false,
        });
      }
    });

  // 4. Client POs Expiring Within 30 Days
  clients
    .filter((c) => c.status !== 'Exited')
    .forEach((c) => {
      c.workLocations.forEach((loc) => {
        loc.pos.forEach((po) => {
          if (!po.poExpiryDate) return;
          const diff = daysBetween(todayIso, po.poExpiryDate);
          if (diff <= 30) {
            alerts.push({
              id: `dl-po-${po.id}`,
              category: 'Client PO',
              severity: diff < 0 ? 'overdue' : diff <= 7 ? 'critical' : 'upcoming',
              title: `PO Expiring: ${po.poNumber} (${c.name})`,
              subtitle: diff < 0 ? `Expired ${Math.abs(diff)}d ago (${po.poExpiryDate})` : `Expires in ${diff}d (${po.poExpiryDate})`,
              dueDateIso: po.poExpiryDate,
              daysRemaining: diff,
              targetNav: 'clients',
              snoozable: true,
            });
          }
        });
      });
    });

  // 5. Overdue Client Invoices (Final IRN with unpaid balance)
  invoices
    .filter((inv) => inv.workflowStage === 'Final IRN' && inv.dueDate)
    .forEach((inv) => {
      const paid = inv.payments.reduce((s, p) => s + p.amount + p.tdsDeducted, 0);
      if (inv.totalAmount - paid <= 1) return;
      const diff = daysBetween(todayIso, inv.dueDate);
      if (diff < 0) {
        alerts.push({
          id: `dl-inv-${inv.id}`,
          category: 'Billing',
          severity: 'overdue',
          title: `Overdue Invoice: ${inv.invoiceNo} (${inv.clientName})`,
          subtitle: `Overdue by ${Math.abs(diff)}d (Due ${inv.dueDate})`,
          dueDateIso: inv.dueDate,
          daysRemaining: diff,
          targetNav: 'billing',
          snoozable: true,
        });
      }
    });

  // 6. DPDP May 13, 2027 Core Enforcement Countdown (shown when within 150 days)
  const dpdpDays = daysBetween(todayIso, DPDP_MILESTONE_ISO);
  if (dpdpDays >= 0 && dpdpDays <= 150) {
    alerts.push({
      id: 'dl-dpdp-milestone-2027',
      category: 'DPDP',
      severity: dpdpDays <= 30 ? 'critical' : 'upcoming',
      title: `DPDP Rules 2025 Enforcement (${DPDP_MILESTONE_ISO})`,
      subtitle: `${dpdpDays} days remaining for multilingual notices & Rule 7 breach readiness`,
      dueDateIso: DPDP_MILESTONE_ISO,
      daysRemaining: dpdpDays,
      targetNav: 'compliance',
      snoozable: true,
    });
  }

  const rank: Record<DeadlineSeverity, number> = { overdue: 0, critical: 1, upcoming: 2 };
  return alerts
    .filter((a) => !a.snoozable || !snoozedIds.has(a.id))
    .sort((a, b) => rank[a.severity] - rank[b.severity] || a.daysRemaining - b.daysRemaining);
};
