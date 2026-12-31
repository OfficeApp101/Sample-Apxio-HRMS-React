import React from 'react';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { STORAGE_KEY, getTodayIso } from '../../config/statutory.config';
import { downloadFile } from '../../engine/formatters';
import { readAuxiliaryStores } from '../../services/auxiliaryStore';
import { storageRepo } from '../../services/storageRepository';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  moduleName?: string;
  dark?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  componentStack: string;
  showDetails: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', componentStack: '', showDetails: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Apxio ErrorBoundary]', error, info.componentStack);
    this.setState({ componentStack: (info.componentStack ?? '').trim().slice(0, 1500) });
  }

  handleEmergencyBackup = (): void => {
    const rawMain = storageRepo.getItem(STORAGE_KEY);
    try {
      const workspace = rawMain ? (JSON.parse(rawMain) as Record<string, unknown>) : {};
      const payload = {
        ...workspace,
        emergencyBackup: true,
        exportedAt: new Date().toISOString(),
        auxiliaryStores: readAuxiliaryStores(),
      };
      downloadFile(
        `Apxio_Emergency_Backup_${getTodayIso()}.json`,
        JSON.stringify(payload, null, 2),
        'application/json'
      );
    } catch {
      downloadFile(
        `Apxio_Emergency_Raw_${getTodayIso()}.txt`,
        rawMain || '{}',
        'text/plain'
      );
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const dark = this.props.dark !== false;
    return (
      <div
        className={`rounded-2xl border p-6 max-w-2xl mx-auto my-8 space-y-4 ${
          dark
            ? 'bg-slate-900/90 border-rose-500/40 text-slate-100'
            : 'bg-white border-rose-300 text-slate-900 shadow-lg'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-rose-500/15 p-2.5 text-rose-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-extrabold text-rose-400">
              Module Recovery — {this.props.moduleName || 'Workspace View'}
            </h2>
            <p className={`text-xs ${dark ? 'text-slate-300' : 'text-slate-600'}`}>
              An unexpected error interrupted this view. Your workspace data remains saved.
            </p>
            <div
              className={`mt-2 rounded-lg border px-3 py-2 font-mono text-[11px] break-all ${
                dark ? 'bg-slate-950 border-slate-800 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {this.state.errorMessage}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '', componentStack: '', showDetails: false })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Reload Module
          </button>
          <button
            type="button"
            onClick={this.handleEmergencyBackup}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <Download className="w-4 h-4" /> Download Emergency Backup
          </button>
        </div>
      </div>
    );
  }
}