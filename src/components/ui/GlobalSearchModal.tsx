import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calculator,
  CornerDownLeft,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Flag,
  Kanban,
  Receipt,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { NavSection, PortalMode } from '../../types/hrms.types';
import { canAccessNav } from '../../config/rbac.config';
import { inr, normalizeMobile } from '../../engine/formatters';
import { useRequisitions } from '../../services/requisitions.store';
import { useInternalStaff } from '../../services/internalStaff.store';
import { useConsultants } from '../../services/consultants.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

interface GlobalSearchModalProps {
  dark: boolean;
  portal?: PortalMode;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenCalculator?: () => void;
}

type SearchCategory =
  | 'ALL'
  | 'Associates'
  | 'Clients'
  | 'Hiring'
  | 'Billing'
  | 'Ops'
  | 'Modules';

interface SearchHit {
  id: string;
  category: Exclude<SearchCategory, 'ALL'>;
  group:
    | 'Module / Action'
    | 'Associate'
    | 'Core Team'
    | 'Advisor'
    | 'Client'
    | 'Hiring Request'
    | 'ATS Candidate'
    | 'Invoice'
    | 'CN / DN'
    | 'F&F Case'
    | 'Claim'
    | 'Advance'
    | 'Support Flag'
    | 'Compliance Challan';
  title: string;
  subtitle: string;
  badge: string;
  targetNav?: NavSection;
  action?: 'calculator';
}

const PORTAL_LABELS: Record<PortalMode, string> = {
  agency: 'Agency Ops',
  client: 'Client Portal',
  associate: 'Associate ESS',
  coreTeam: 'Core Team ESS',
  advisor: 'Advisor Portal',
};

const MODULE_SHORTCUTS: {
  nav?: NavSection;
  action?: 'calculator';
  title: string;
  keywords: string;
  badge: string;
}[] = [
  {
    action: 'calculator',
    title: 'Quick Salary Calculator (CTC ↔ Gross ↔ Net)',
    keywords: 'salary calculator ctc gross net take home nth quote breakup hra mw',
    badge: 'Tool',
  },
  { nav: 'command', title: 'Command Center (Control Tower)', keywords: 'dashboard home kpi margin wip expiry radar', badge: 'Module' },
  { nav: 'clients', title: 'Client 360° (Accounts, Sites & POs)', keywords: 'clients accounts gstin po sow rate card exit', badge: 'Module' },
  { nav: 'associates', title: 'Associate 360° (Staff, Letters & Joining Kit)', keywords: 'associates employees prejoining letters pdf form 11 form 2 esic', badge: 'Module' },
  { nav: 'coreTeam', title: 'Core Team (Internal HRMS, Payroll & Approvals)', keywords: 'core team internal staff payroll leaves expenses letters fnf', badge: 'Module' },
  { nav: 'advisors', title: 'Advisors & Consultants (194J Retainers & Form 16A)', keywords: 'advisors consultants retainer 194j form 16a gst', badge: 'Module' },
  { nav: 'audit', title: 'Approvals & Audit Center (Bulk & Selective Queue)', keywords: 'audit approvals pending bulk selective queue override logs', badge: 'Module' },
  { nav: 'ats', title: 'ATS Tracker (Hiring Requests & SLA Scorecard)', keywords: 'ats hiring req candidates pipeline recruiter sla scorecard commission', badge: 'Module' },
  { nav: 'payroll', title: 'Payroll Engine (Batch 1 & Batch 2)', keywords: 'payroll salary register attendance lop overtime batch 2 neft lock', badge: 'Module' },
  { nav: 'reimbursements', title: 'Reimbursements & Expense Claims', keywords: 'reimbursements expense claims travel bills', badge: 'Module' },
  { nav: 'fnf', title: 'F&F Settlements', keywords: 'fnf exit resignation noc gratuity encashment', badge: 'Module' },
  { nav: 'compliance', title: 'Compliance Hub & Minimum Wages', keywords: 'compliance epf esic pt tds lwf minimum wages vda ecr challan', badge: 'Module' },
  { nav: 'billing', title: 'Client Billing & AR (SAC 998513)', keywords: 'billing invoices proforma irn gst gstr1 tally zoho form 16a credit debit note', badge: 'Module' },
  { nav: 'mis', title: 'MIS & Reports Hub (CSV / ZIP Exports)', keywords: 'mis reports export csv zip bank utr reconciler tpa insurance form 10', badge: 'Module' },
  { nav: 'support', title: 'Support & Flags Center', keywords: 'support flags tickets helpdesk escalations', badge: 'Module' },
  { nav: 'users', title: 'Users & Access Control (RBAC)', keywords: 'users roles rbac permissions handover', badge: 'Module' },
  { nav: 'integrations', title: 'Rules, Settings & Migration Vault', keywords: 'api webhooks migration backup parity json rules', badge: 'Module' },
];

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  dark,
  portal = 'agency',
  onClose,
  onNavigate,
  onOpenCalculator,
}) => {
  const {
    activeCycle,
    activeUser,
    clients,
    associates,
    candidates,
    invoices,
    notes,
    fnfs,
    claims,
    advances,
    flags,
    compliance,
  } = useWorkspace();
  const { requisitions } = useRequisitions();
  const { staff: coreStaff } = useInternalStaff();
  const { advisors } = useConsultants();
  const { bdr, muted } = getThemeClasses(dark);

  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<SearchCategory>('ALL');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    const qDigits = normalizeMobile(query);
    const hits: SearchHit[] = [];
    const allow = (nav?: NavSection): boolean =>
      portal === 'agency' && (!nav || canAccessNav(activeUser, nav));

    if (!q) {
      if (onOpenCalculator && (catFilter === 'ALL' || catFilter === 'Modules')) {
        hits.push({
          id: 'act-calc',
          category: 'Modules',
          group: 'Module / Action',
          title: 'Open 2026 Quick Salary Calculator',
          subtitle: `Active Cycle: ${activeCycle} • Solve CTC, Gross, or Net Take-Home`,
          badge: 'Quick Tool',
          action: 'calculator',
        });
      }
      if ((catFilter === 'ALL' || catFilter === 'Clients') && allow('clients')) {
        clients.slice(0, 3).forEach((c) =>
          hits.push({
            id: `cli-${c.id}`,
            category: 'Clients',
            group: 'Client',
            title: c.name,
            subtitle: `${c.clientCode ? `${c.clientCode} • ` : ''}${c.gstin} • ${c.state} • SPOC: ${c.contactName || '—'}`,
            badge: `${c.workLocations.length} Sites`,
            targetNav: 'clients',
          })
        );
      }
      if ((catFilter === 'ALL' || catFilter === 'Associates') && allow('associates')) {
        associates.slice(0, 4).forEach((a) =>
          hits.push({
            id: `asc-${a.id}`,
            category: 'Associates',
            group: 'Associate',
            title: a.fullName,
            subtitle: `${a.empCode || a.applicationRef || 'Pre-Join'} • ${a.clientName} • ${a.role}`,
            badge: a.status,
            targetNav: 'associates',
          })
        );
      }
      if ((catFilter === 'ALL' || catFilter === 'Ops') && allow('support')) {
        flags
          .filter((f) => f.status !== 'Resolved' && f.status !== 'Closed')
          .slice(0, 2)
          .forEach((f) =>
            hits.push({
              id: `flg-${f.id}`,
              category: 'Ops',
              group: 'Support Flag',
              title: `${f.ticketNo} — ${f.title}`,
              subtitle: `${f.category} • Routed to ${f.assignedToRole}`,
              badge: f.priority,
              targetNav: 'support',
            })
          );
      }
      return hits;
    }

    if (catFilter === 'ALL' || catFilter === 'Modules') {
      MODULE_SHORTCUTS.forEach((m, idx) => {
        if (m.action === 'calculator' && !onOpenCalculator) return;
        if (m.nav && !allow(m.nav)) return;
        if (`${m.title} ${m.keywords}`.toLowerCase().includes(q)) {
          hits.push({
            id: `mod-${idx}`,
            category: 'Modules',
            group: 'Module / Action',
            title: m.title,
            subtitle: m.action === 'calculator' ? 'Instant CTC / Gross / NTH modal' : `Jump to module (${activeCycle})`,
            badge: m.badge,
            targetNav: m.nav,
            action: m.action,
          });
        }
      });
    }

    if ((catFilter === 'ALL' || catFilter === 'Associates') && allow('associates')) {
      associates.forEach((a) => {
        const hay =
          `${a.fullName} ${a.empCode} ${a.applicationRef ?? ''} ${a.mobileNumber ?? ''} ${a.email ?? ''} ${a.panNumber} ${a.uanNumber} ${a.esicNumber ?? ''} ${a.clientName} ${a.location} ${a.state} ${a.role} ${a.poNumber}`
            .toLowerCase();
        const mobMatch = qDigits.length >= 4 && normalizeMobile(a.mobileNumber ?? '').includes(qDigits);
        if (hay.includes(q) || mobMatch) {
          hits.push({
            id: `asc-${a.id}`,
            category: 'Associates',
            group: 'Associate',
            title: a.fullName,
            subtitle: `${a.empCode || a.applicationRef || 'Pre-Join'} • ${a.clientName} • PAN ${a.panNumber || '—'}`,
            badge: a.status,
            targetNav: 'associates',
          });
        }
      });
    }

    if ((catFilter === 'ALL' || catFilter === 'Clients') && allow('clients')) {
      clients.forEach((c) => {
        const poStr = c.workLocations.flatMap((l) => l.pos.map((p) => p.poNumber)).join(' ');
        const hay =
          `${c.clientCode ?? ''} ${c.name} ${c.gstin} ${c.panNumber} ${c.state} ${c.contactName} ${c.industry} ${poStr}`
            .toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            id: `cli-${c.id}`,
            category: 'Clients',
            group: 'Client',
            title: `${c.name}${c.clientCode ? ` (${c.clientCode})` : ''}`,
            subtitle: `GSTIN ${c.gstin} • PAN ${c.panNumber} • ${c.state}`,
            badge: c.status === 'Exited' ? 'Exited' : `${c.workLocations.length} Sites`,
            targetNav: 'clients',
          });
        }
      });
    }

    if ((catFilter === 'ALL' || catFilter === 'Hiring') && allow('ats')) {
      requisitions.forEach((r) => {
        const hay =
          `${r.reqCode} ${r.clientName} ${r.roleTitle} ${r.location} ${r.assignedRecruiter ?? ''} ${r.assignedHrOps ?? ''} ${r.status}`
            .toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            id: `req-${r.id}`,
            category: 'Hiring',
            group: 'Hiring Request',
            title: `${r.reqCode} — ${r.roleTitle}`,
            subtitle: `${r.clientName} (${r.location}) • ${r.openings} opening(s)`,
            badge: r.status,
            targetNav: 'ats',
          });
        }
      });

      candidates.forEach((c) => {
        const hay =
          `${c.fullName} ${c.applicationRef} ${c.requisitionCode ?? ''} ${c.mobileNumber} ${c.clientName} ${c.role} ${c.recruiterName} ${c.stage}`
            .toLowerCase();
        const mobMatch = qDigits.length >= 4 && normalizeMobile(c.mobileNumber).includes(qDigits);
        if (hay.includes(q) || mobMatch) {
          hits.push({
            id: `ats-${c.id}`,
            category: 'Hiring',
            group: 'ATS Candidate',
            title: c.fullName,
            subtitle: `${c.applicationRef}${c.requisitionCode ? ` • ${c.requisitionCode}` : ''} • ${c.clientName}`,
            badge: c.stage,
            targetNav: 'ats',
          });
        }
      });
    }

    if ((catFilter === 'ALL' || catFilter === 'Billing') && allow('billing')) {
      invoices.forEach((inv) => {
        const hay =
          `${inv.invoiceNo} ${inv.clientName} ${inv.category} ${inv.billingMonth} ${inv.poNumber ?? ''} ${inv.workflowStage ?? ''}`
            .toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            id: `inv-${inv.id}`,
            category: 'Billing',
            group: 'Invoice',
            title: inv.invoiceNo,
            subtitle: `${inv.clientName} • ${inv.category} (${inv.billingMonth}) • ${inr(inv.totalAmount)}`,
            badge: inv.billingMonth === activeCycle ? `${activeCycle}` : inv.workflowStage ?? inv.gstType,
            targetNav: 'billing',
          });
        }
      });

      notes.forEach((n) => {
        const hay = `${n.noteNo} ${n.invoiceNo} ${n.clientName} ${n.type} ${n.reason}`.toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            id: `note-${n.id}`,
            category: 'Billing',
            group: 'CN / DN',
            title: `${n.noteNo} (${n.type})`,
            subtitle: `${n.clientName} • Ref ${n.invoiceNo} • ${inr(n.totalAmount)}`,
            badge: n.type,
            targetNav: 'billing',
          });
        }
      });
    }

    if (catFilter === 'ALL' || catFilter === 'Ops') {
      if (allow('fnf')) {
        fnfs.forEach((f) => {
          const hay = `${f.fullName} ${f.empCode} ${f.clientName} ${f.lastWorkingDay} ${f.exitReason} ${f.status}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `fnf-${f.id}`,
              category: 'Ops',
              group: 'F&F Case',
              title: `${f.fullName} (${f.empCode})`,
              subtitle: `${f.clientName} • LWD ${f.lastWorkingDay} • ${f.exitReason}`,
              badge: f.status,
              targetNav: 'fnf',
            });
          }
        });
      }

      if (allow('reimbursements')) {
        claims.forEach((c) => {
          const hay = `${c.receiptRef} ${c.associateName} ${c.clientName} ${c.category} ${c.status}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `clm-${c.id}`,
              category: 'Ops',
              group: 'Claim',
              title: `${c.receiptRef} — ${c.associateName}`,
              subtitle: `${c.category} • ${c.clientName} • ${inr(c.amount + c.gstAmount)}`,
              badge: c.status,
              targetNav: 'reimbursements',
            });
          }
        });
      }

      if (allow('payroll')) {
        advances.forEach((adv) => {
          const hay = `${adv.empCode} ${adv.associateName} ${adv.clientName} ${adv.type} ${adv.status} ${adv.reason}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `adv-${adv.id}`,
              category: 'Ops',
              group: 'Advance',
              title: `${adv.associateName} (${adv.empCode})`,
              subtitle: `${adv.type} • Principal ${inr(adv.principalAmount)} • EMI ${inr(adv.monthlyEmi)}/mo`,
              badge: adv.status,
              targetNav: 'payroll',
            });
          }
        });
      }

      if (allow('support')) {
        flags.forEach((f) => {
          const hay =
            `${f.ticketNo} ${f.title} ${f.category} ${f.clientName ?? ''} ${f.linkedEntityRef ?? ''} ${f.raisedByName} ${f.assignedToRole} ${f.status}`
              .toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `flg-${f.id}`,
              category: 'Ops',
              group: 'Support Flag',
              title: `${f.ticketNo} — ${f.title}`,
              subtitle: `${f.assignedToRole}${f.clientName ? ` • ${f.clientName}` : ''}`,
              badge: f.status,
              targetNav: 'support',
            });
          }
        });
      }

      if (allow('compliance')) {
        compliance.forEach((c) => {
          const hay = `${c.act} ${c.jurisdiction} ${c.challanRef} ${c.dueDate} ${c.status}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `cmp-${c.id}`,
              category: 'Ops',
              group: 'Compliance Challan',
              title: c.act,
              subtitle: `${c.jurisdiction} • Due ${c.dueDate} • ${c.challanRef} • ${inr(c.amount)}`,
              badge: c.status,
              targetNav: 'compliance',
            });
          }
        });
      }
    }

    if ((catFilter === 'ALL' || catFilter === 'Associates') && allow('coreTeam')) {
      coreStaff.forEach((s) => {
        const hay =
          `${s.fullName} ${s.empCode} ${s.department ?? ''} ${s.role} ${s.state} ${s.panNumber} ${s.uanNumber} ${s.mobileNumber ?? ''}`
            .toLowerCase();
        if (hay.includes(q) || (qDigits.length >= 4 && normalizeMobile(s.mobileNumber ?? '').includes(qDigits))) {
          hits.push({
            id: `core-${s.id}`,
            category: 'Associates',
            group: 'Core Team',
            title: s.fullName,
            subtitle: `${s.empCode} • ${s.department || 'Core'} • ${s.role} • ${s.state}`,
            badge: s.status,
            targetNav: 'coreTeam',
          });
        }
      });
    }

    if ((catFilter === 'ALL' || catFilter === 'Associates') && allow('advisors')) {
      advisors.forEach((a) => {
        const hay =
          `${a.fullName} ${a.empCode} ${a.role} ${a.panNumber} ${a.clientName} ${a.state} ${a.mobileNumber ?? ''}`
            .toLowerCase();
        if (hay.includes(q) || (qDigits.length >= 4 && normalizeMobile(a.mobileNumber ?? '').includes(qDigits))) {
          hits.push({
            id: `adv-${a.id}`,
            category: 'Associates',
            group: 'Advisor',
            title: a.fullName,
            subtitle: `${a.empCode} • ${a.role} • ${a.clientName} • ${inr(a.monthlyRetainerFee ?? a.monthlyGross)}/mo`,
            badge: 'Advisor',
            targetNav: 'advisors',
          });
        }
      });
    }

    return hits.slice(0, 28);
  }, [
    query,
    catFilter,
    portal,
    activeCycle,
    activeUser,
    onOpenCalculator,
    clients,
    associates,
    requisitions,
    candidates,
    invoices,
    notes,
    fnfs,
    claims,
    advances,
    flags,
    compliance,
    coreStaff,
    advisors,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, catFilter]);

  const selectHit = (hit: SearchHit): void => {
    if (hit.action === 'calculator' && onOpenCalculator) {
      onClose();
      onOpenCalculator();
      return;
    }
    if (hit.targetNav) {
      onNavigate(hit.targetNav);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(Math.max(0, results.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault();
      selectHit(results[activeIdx]);
    }
  };

  const iconFor = (g: SearchHit['group']) => {
    if (g === 'Module / Action') return <Calculator className="w-4 h-4 text-violet-400 shrink-0" />;
    if (g === 'Client') return <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />;
    if (g === 'Associate' || g === 'Core Team' || g === 'Advisor') return <Users className="w-4 h-4 text-emerald-400 shrink-0" />;
    if (g === 'Hiring Request') return <Briefcase className="w-4 h-4 text-cyan-400 shrink-0" />;
    if (g === 'ATS Candidate') return <Kanban className="w-4 h-4 text-amber-400 shrink-0" />;
    if (g === 'Invoice') return <FileText className="w-4 h-4 text-cyan-400 shrink-0" />;
    if (g === 'CN / DN') return <CreditCard className="w-4 h-4 text-rose-400 shrink-0" />;
    if (g === 'Claim') return <Receipt className="w-4 h-4 text-emerald-400 shrink-0" />;
    if (g === 'Advance') return <Wallet className="w-4 h-4 text-amber-400 shrink-0" />;
    if (g === 'Support Flag') return <Flag className="w-4 h-4 text-amber-400 shrink-0" />;
    if (g === 'Compliance Challan') return <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />;
    if (g === 'F&F Case') return <UserCheck className="w-4 h-4 text-fuchsia-400 shrink-0" />;
    return <FileSpreadsheet className="w-4 h-4 text-indigo-400 shrink-0" />;
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-start justify-center pt-[6vh] sm:pt-[10vh] p-3 sm:p-4">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global Quick Search"
        onKeyDown={handleKeyDown}
        className={`relative z-10 w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden ${
          dark
            ? 'bg-[#0F172A] border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className={`flex items-center gap-3 px-4 py-3.5 border-b ${bdr}`}>
          <Search className="w-4 h-4 text-indigo-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ID, PAN, UAN, Mobile, CLI1, REQ, APP, Invoice, FLG, TRRN, or Calculator..."
            className="flex-1 bg-transparent text-sm outline-none"
          />
          <span className="hidden sm:inline-flex items-center rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-400 shrink-0">
            {PORTAL_LABELS[portal]} • {activeCycle}
          </span>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer" aria-label="Close Search">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 border-b text-[11px] ${bdr}`}>
          {(
            [
              ['ALL', 'All'],
              ['Associates', 'People'],
              ['Clients', 'Clients & POs'],
              ['Hiring', 'REQ & ATS'],
              ['Billing', 'Invoices & CN/DN'],
              ['Ops', 'F&F, Flags & Challans'],
              ['Modules', 'Modules & Tools'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCatFilter(k)}
              className={`shrink-0 rounded-lg px-2.5 py-1 font-bold cursor-pointer transition ${
                catFilter === k
                  ? 'bg-indigo-600 text-white'
                  : `${muted} hover:bg-slate-800/40`
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className={`py-10 text-center text-xs ${muted}`}>
              No matching records found for &quot;{query}&quot; in {PORTAL_LABELS[portal]}.
            </div>
          ) : (
            results.map((hit, idx) => (
              <button
                key={hit.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => selectHit(hit)}
                className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition cursor-pointer ${
                  idx === activeIdx
                    ? 'bg-indigo-600/20 border border-indigo-500/40'
                    : 'border border-transparent hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {iconFor(hit.group)}
                  <div className="min-w-0">
                    <div className="font-bold truncate">
                      {hit.title}{' '}
                      <span className={`font-normal text-[10px] ml-1 ${muted}`}>• {hit.group}</span>
                    </div>
                    <div className={`text-[11px] truncate ${muted}`}>{hit.subtitle}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-md bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                    {hit.badge}
                  </span>
                  {idx === activeIdx && <CornerDownLeft className="w-3.5 h-3.5 text-indigo-400" />}
                </div>
              </button>
            ))
          )}
        </div>

        <div className={`flex items-center justify-between px-4 py-2 border-t text-[10px] ${bdr} ${muted}`}>
          <span>↑↓ Navigate • Enter Open • Esc Close</span>
          <span className="font-mono">Cycle: {activeCycle} • Ctrl + K</span>
        </div>
      </div>
    </div>
  );
};
