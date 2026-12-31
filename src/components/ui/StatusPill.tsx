import React from 'react';

export const StatusPill: React.FC<{ status: string }> = ({ status }) => {
  const cls =
    status === 'Active' || status === 'Paid' || status === 'Settled' || status === 'Filed'
      ? 'bg-emerald-500/15 text-emerald-400'
      : status === 'Pre-Joining' || status === 'Maternity Leave'
      ? 'bg-violet-500/15 text-violet-400'
      : status === 'Approved' || status === 'Bench'
      ? 'bg-cyan-500/15 text-cyan-400'
      : status === 'Partial'
      ? 'bg-indigo-500/15 text-indigo-400'
      : status === 'Exited'
      ? 'bg-slate-500/20 text-slate-300'
      : status === 'Notice Period' ||
        status === 'Rejected' ||
        status === 'Overdue' ||
        status === 'Absconding'
      ? 'bg-rose-500/15 text-rose-400'
      : 'bg-amber-500/15 text-amber-400';

  return <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${cls}`}>{status}</span>;
};