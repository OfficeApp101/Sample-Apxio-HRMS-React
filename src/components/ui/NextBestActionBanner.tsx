import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Info, Sparkles, X } from 'lucide-react';

export type NbaSeverity = 'info' | 'warning' | 'critical' | 'success';

export interface NextBestActionItem {
  id: string;
  severity: NbaSeverity;
  title: string;
  description: string;
  ctaLabel?: string;
  onAction?: () => void;
  dismissible?: boolean;
  onDismiss?: () => void;
}

interface NextBestActionBannerProps {
  dark: boolean;
  items: NextBestActionItem[];
}

const SEVERITY_STYLES: Record<
  NbaSeverity,
  { dark: string; light: string; cta: string; icon: React.ComponentType<{ className?: string }> }
> = {
  info: {
    dark: 'border-indigo-500/35 bg-indigo-500/10 text-indigo-200',
    light: 'border-indigo-300 bg-indigo-50 text-indigo-900',
    cta: 'bg-indigo-600 hover:bg-indigo-500 text-white',
    icon: Sparkles,
  },
  warning: {
    dark: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
    light: 'border-amber-300 bg-amber-50 text-amber-950',
    cta: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
    icon: AlertTriangle,
  },
  critical: {
    dark: 'border-rose-500/45 bg-rose-500/10 text-rose-200',
    light: 'border-rose-300 bg-rose-50 text-rose-950',
    cta: 'bg-rose-600 hover:bg-rose-500 text-white',
    icon: AlertTriangle,
  },
  success: {
    dark: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
    light: 'border-emerald-300 bg-emerald-50 text-emerald-950',
    cta: 'bg-emerald-600 hover:bg-emerald-500 text-white',
    icon: CheckCircle2,
  },
};

export const NextBestActionBanner: React.FC<NextBestActionBannerProps> = ({ dark, items }) => {
  if (items.length === 0) return null;

  return (
    <div className="space-y-2" role="region" aria-label="Recommended Next Actions">
      {items.map((item) => {
        const style = SEVERITY_STYLES[item.severity] ?? {
          ...SEVERITY_STYLES.info,
          icon: Info,
        };
        const Icon = style.icon;
        return (
          <div
            key={item.id}
            className={`rounded-2xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs transition ${
              dark ? style.dark : style.light
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <Icon className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="font-extrabold">{item.title}: </span>
                <span className="opacity-90">{item.description}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {item.ctaLabel && item.onAction && (
                <button
                  type="button"
                  onClick={item.onAction}
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold shadow-sm transition cursor-pointer ${style.cta}`}
                >
                  <span>{item.ctaLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {item.dismissible && item.onDismiss && (
                <button
                  type="button"
                  onClick={item.onDismiss}
                  aria-label={`Dismiss ${item.title}`}
                  className="rounded-lg p-1 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};