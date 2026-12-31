import React from 'react';
import { AlertTriangle, BadgeCheck } from 'lucide-react';
import { useWorkspace } from '../../store/WorkspaceContext';

export const ToastStack: React.FC<{ dark?: boolean }> = ({ dark: darkProp }) => {
  const { toasts } = useWorkspace();
  const dark = darkProp ?? (typeof document !== 'undefined' ? !document.documentElement.classList.contains('light-theme') : true);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[150] space-y-2 max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-xl border px-4 py-2.5 text-xs shadow-xl backdrop-blur-md ${
            dark
              ? t.tone === 'warning'
                ? 'apx-dark-card border-amber-500/45 bg-amber-950/95 text-amber-100'
                : 'apx-dark-card border-emerald-500/45 bg-slate-900/95 text-slate-100'
              : t.tone === 'warning'
              ? 'border-amber-400 bg-amber-50 text-amber-950'
              : 'border-emerald-400 bg-white text-slate-900'
          }`}
        >
          <div className="font-bold flex items-center gap-1.5">
            {t.tone === 'warning' ? (
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${dark ? 'text-amber-400' : 'text-amber-600'}`}
              />
            ) : (
              <BadgeCheck
                className={`w-4 h-4 shrink-0 ${dark ? 'text-emerald-400' : 'text-emerald-600'}`}
              />
            )}
            <span>{t.title}</span>
          </div>
          <div className={`mt-0.5 ${dark ? 'text-slate-300' : 'text-slate-600'}`}>{t.desc}</div>
        </div>
      ))}
    </div>
  );
};
