import React, { useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import type { Associate } from '../../types/hrms.types';
import { getPortalRoutingPolicy, type PortalEntityType } from '../../config/rbac.config';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { StatusPill } from '../ui/StatusPill';

export interface PortalTicketsPanelProps {
  dark: boolean;
  entityType: PortalEntityType;
  member: Associate;
  entityRef?: string;
  categories?: string[];
}

const DEFAULT_CATEGORIES: Record<PortalEntityType, string[]> = {
  coreTeam: [
    'Payslip / LOP Query',
    'PF / UAN / ESIC Correction',
    'HR Letter / Verification Request',
    'Expense / Advance Query',
    'IT Asset / Admin Support',
  ],
  advisor: [
    'Advisor Payout / TDS 194J Query',
    'Form 16A Certificate Request',
    'Agreement / Deliverable Clarification',
    'Client Engagement Support',
  ],
  associate: [
    'Payslip / LOP Query',
    'PF / UAN / ESIC Correction',
    'GMC Insurance E-Card Request',
    'HR Letter / Verification Request',
    'Reimbursement Status Query',
    'F&F / NOC Clearance Follow-Up',
  ],
};

export const PortalTicketsPanel: React.FC<PortalTicketsPanelProps> = ({
  dark,
  entityType,
  member,
  entityRef,
  categories,
}) => {
  const { flags, raiseFlag, toast } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const hasClient = Boolean(member.clientId && member.clientId !== 'INTERNAL');
  const routing = getPortalRoutingPolicy(entityType, hasClient);
  const catOptions = categories && categories.length > 0 ? categories : DEFAULT_CATEGORIES[entityType];
  const refKey = entityRef || member.empCode || member.applicationRef || member.id;
  const clientLabel = member.clientName || routing.clientFallback;

  const [category, setCategory] = useState<string>(catOptions[0] ?? 'General Query');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const myTickets = flags.filter(
    (f) => f.linkedEntityRef === refKey || f.linkedEntityRef === member.id
  );

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!title.trim()) {
      toast('Subject Required', 'Enter a short subject for your ticket.', 'warning');
      return;
    }
    const prefixTag =
      entityType === 'coreTeam' ? '[Core Team]' : entityType === 'advisor' ? '[Advisor]' : '[Associate]';
    raiseFlag({
      channel: 'Associate Ticket',
      category,
      priority: 'Normal',
      title: `${prefixTag} ${title.trim()}`,
      description: description.trim() || `Raised from ${prefixTag} Self-Service Portal.`,
      assignedToRole: routing.assignedToRole,
      linkedModule: routing.linkedModule,
      linkedEntityRef: refKey,
      linkedEntityName: member.fullName,
      clientName: clientLabel,
    });
    toast('Ticket Raised', `Routed to ${routing.approverLabel}.`);
    setTitle('');
    setDescription('');
  };

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold flex items-center gap-1.5">
          <LifeBuoy className="w-4 h-4 text-indigo-400" />
          Helpdesk ({routing.approverLabel})
        </h3>
        <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-bold text-indigo-300">
          {myTickets.length} Ticket{myTickets.length === 1 ? '' : 's'}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2 text-xs">
        <div className="grid gap-2 sm:grid-cols-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={`rounded-xl border px-3 py-2 ${inp}`}
          >
            {catOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Subject *"
            className={`sm:col-span-2 rounded-xl border px-3 py-2 ${inp}`}
          />
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          placeholder="Details (optional)"
          className={`w-full rounded-xl border px-3 py-2 ${inp}`}
        />
        <button
          type="submit"
          className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
        >
          Submit Ticket
        </button>
      </form>

      <div className="space-y-1.5 max-h-48 overflow-y-auto">
        {myTickets.length === 0 ? (
          <div className={`text-xs py-3 text-center ${muted}`}>No tickets yet.</div>
        ) : (
          myTickets.map((t) => (
            <div key={t.id} className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${bdr}`}>
              <div className="min-w-0">
                <div className="truncate">
                  <strong className="font-mono text-indigo-400">{t.ticketNo}</strong> • {t.title}
                </div>
                <div className={`text-[10px] ${muted}`}>
                  {t.category} • {t.assignedToRole} • {t.createdAt}
                </div>
              </div>
              <StatusPill status={t.status} />
            </div>
          ))
        )}
      </div>
    </div>
  );
};