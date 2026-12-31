import React from 'react';
import { CheckCircle2, Clock, FileEdit, Lock, XCircle } from 'lucide-react';

export type CanonicalApprovalState = 'Draft' | 'Pending' | 'Approved' | 'Rejected' | 'Locked';

interface ApprovalStageBadgeProps {
  stage?: 1 | 2 | 3 | 'rejected';
  lifecycle?: CanonicalApprovalState;
  labels?: [string, string, string];
  rejectedLabel?: string;
}

const LIFECYCLE_STEPS: ReadonlyArray<Exclude<CanonicalApprovalState, 'Rejected'>> = [
  'Draft',
  'Pending',
  'Approved',
  'Locked',
];

export const ApprovalStageBadge: React.FC<ApprovalStageBadgeProps> = ({
  stage,
  lifecycle,
  labels = ['Submitted', 'Client Approved', 'Agency Settled'],
  rejectedLabel = 'Rejected / Closed',
}) => {
  if (lifecycle) {
    if (lifecycle === 'Rejected') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 text-[10px] font-bold text-rose-400">
          <XCircle className="w-3 h-3" /> {rejectedLabel}
        </span>
      );
    }

    const activeIdx = LIFECYCLE_STEPS.indexOf(lifecycle);
    return (
      <div
        className="inline-flex flex-wrap items-center justify-center gap-1 text-[9px] font-bold"
        title={`Approval Lifecycle: ${lifecycle}`}
      >
        {LIFECYCLE_STEPS.map((stepName, idx) => {
          const done = idx < activeIdx || (stepName === 'Locked' && lifecycle === 'Locked');
          const current = idx === activeIdx && lifecycle !== 'Locked';
          return (
            <React.Fragment key={stepName}>
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 ${
                  done
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : current
                    ? stepName === 'Draft'
                      ? 'bg-slate-500/20 text-slate-300 border border-slate-500/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-slate-500/10 text-slate-500'
                }`}
              >
                {stepName === 'Locked' && done ? (
                  <Lock className="w-2.5 h-2.5" />
                ) : done ? (
                  <CheckCircle2 className="w-2.5 h-2.5" />
                ) : current && stepName === 'Draft' ? (
                  <FileEdit className="w-2.5 h-2.5" />
                ) : current ? (
                  <Clock className="w-2.5 h-2.5" />
                ) : null}
                <span>{stepName}</span>
              </span>
              {idx < LIFECYCLE_STEPS.length - 1 && <span className="text-slate-500">→</span>}
            </React.Fragment>
          );
        })}
      </div>
    );
  }

  const resolvedStage = stage ?? 1;
  if (resolvedStage === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[9px] font-bold text-rose-300">
        <XCircle className="w-2.5 h-2.5" /> {rejectedLabel}
      </span>
    );
  }

  return (
    <div
      className="inline-flex flex-wrap items-center gap-1 text-[9px] font-bold"
      title={`Workflow Stage ${resolvedStage} of 3: ${labels[resolvedStage - 1]}`}
    >
      {labels.map((lbl, idx) => {
        const step = (idx + 1) as 1 | 2 | 3;
        const done = step < resolvedStage || (step === 3 && resolvedStage === 3);
        const current = step === resolvedStage && resolvedStage < 3;
        return (
          <React.Fragment key={lbl}>
            <span
              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 ${
                done
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : current
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-slate-500/10 text-slate-400'
              }`}
            >
              {done ? (
                <CheckCircle2 className="w-2.5 h-2.5" />
              ) : current ? (
                <Clock className="w-2.5 h-2.5" />
              ) : null}
              <span>{lbl}</span>
            </span>
            {idx < 2 && <span className="text-slate-500">→</span>}
          </React.Fragment>
        );
      })}
    </div>
  );
};
