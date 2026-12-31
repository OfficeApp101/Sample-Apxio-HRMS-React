import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { downloadFile } from '../../engine/formatters';
import { getUiSoundLevel, setUiSoundLevel, type SoundLevel } from '../../plugins/UiSoundPlugin';
import { readMasterRules, writeMasterRules, type MasterRulesConfig } from '../../services/masterRules.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export interface BackupRestoreModalProps {
  dark: boolean;
  onClose: () => void;
}

type WorkspaceSnapshot = ReturnType<ReturnType<typeof useWorkspace>['buildSnapshot']>;

interface SelectiveBundle {
  kind: 'apxio_selective_pack_v1';
  exportedAt: string;
  uiSoundLevel?: SoundLevel;
  masterRules?: MasterRulesConfig;
  agencyProfile?: WorkspaceSnapshot['agencyProfile'];
  agencyOffices?: WorkspaceSnapshot['agencyOffices'];
  letterTemplates?: WorkspaceSnapshot['letterTemplates'];
  minWagesConfig?: WorkspaceSnapshot['minWagesConfig'];
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({ dark, onClose }) => {
  const {
    buildSnapshot,
    restoreSnapshot,
    resetDemoData,
    clearAllData,
    recordBackupExported,
    storageUsage,
    lastBackupAt,
    setAgencyProfile,
    setAgencyOffices,
    setLetterTemplates,
    setMinWagesConfig,
    toast,
  } = useWorkspace();
  const { bdr, muted } = getThemeClasses(dark);

  const [sel, setSel] = useState({
    sound: true,
    masterRules: true,
    hqOffices: false,
    templates: false,
    minWages: false,
  });
  const [confirmAction, setConfirmAction] = useState<'none' | 'demo' | 'clean'>('none');

  const handleFullExport = (): void => {
    const snap = buildSnapshot();
    downloadFile(
      `Apxio_Full_Backup_${getTodayIso()}.json`,
      JSON.stringify(snap, null, 2),
      'application/json'
    );
    recordBackupExported();
    toast('Full Backup Exported', 'Saved complete workspace and auxiliary stores.');
  };

  const handleSelectiveExport = (): void => {
    const snap = buildSnapshot();
    const pack: SelectiveBundle = {
      kind: 'apxio_selective_pack_v1',
      exportedAt: new Date().toISOString(),
      ...(sel.sound ? { uiSoundLevel: getUiSoundLevel() } : {}),
      ...(sel.masterRules ? { masterRules: readMasterRules() } : {}),
      ...(sel.hqOffices ? { agencyProfile: snap.agencyProfile, agencyOffices: snap.agencyOffices } : {}),
      ...(sel.templates ? { letterTemplates: snap.letterTemplates } : {}),
      ...(sel.minWages ? { minWagesConfig: snap.minWagesConfig } : {}),
    };
    downloadFile(
      `Apxio_Selective_Config_${getTodayIso()}.json`,
      JSON.stringify(pack, null, 2),
      'application/json'
    );
    toast('Selective Pack Exported', 'Downloaded selected configuration modules.');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as Record<string, unknown>;
        if (parsed.kind === 'apxio_selective_pack_v1') {
          const pack = parsed as unknown as SelectiveBundle;
          const applied: string[] = [];
          if (pack.uiSoundLevel) {
            setUiSoundLevel(pack.uiSoundLevel);
            applied.push('Sound');
          }
          if (pack.masterRules) {
            writeMasterRules(pack.masterRules);
            applied.push('Master Rules');
          }
          if (pack.agencyProfile) {
            setAgencyProfile(pack.agencyProfile);
            applied.push('HQ Profile');
          }
          if (pack.agencyOffices && pack.agencyOffices.length > 0) {
            setAgencyOffices(pack.agencyOffices);
            applied.push('Offices');
          }
          if (pack.letterTemplates) {
            setLetterTemplates(pack.letterTemplates);
            applied.push('Letter Templates');
          }
          if (pack.minWagesConfig) {
            setMinWagesConfig(pack.minWagesConfig);
            applied.push('Min Wages');
          }
          toast(
            'Selective Config Imported',
            applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'No recognized settings found.'
          );
          return;
        }
        const target =
          parsed.workspace && typeof parsed.workspace === 'object'
            ? (parsed.workspace as Record<string, unknown>)
            : parsed;
        restoreSnapshot(target);
      } catch {
        toast('Import Failed', 'Invalid JSON backup file.', 'warning');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <Modal
      title="Backup, Selective Import & Reset"
      subtitle="Export full snapshots, import selective configs, or reset workspace data"
      onClose={onClose}
      dark={dark}
      maxW="max-w-xl"
    >
      <div className="space-y-4 text-xs">
        <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Storage Usage: <strong className="font-mono">{storageUsage.pct}%</strong>
              {lastBackupAt ? ` • Last Backup: ${lastBackupAt}` : ' • No backup exported yet'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
            <CheckCircle2 className="w-3 h-3" /> Auto-Save Active
          </span>
        </div>

        <div className={`rounded-xl border p-4 space-y-2.5 ${bdr}`}>
          <div className="font-extrabold text-indigo-400">1. Full Workspace Backup &amp; Restore</div>
          <p className={muted}>
            Exports or restores all clients, associates, Core Team, Advisors, payroll, invoices, and auxiliary stores.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleFullExport}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Full Backup (.json)
            </button>
            <label className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr} hover:border-emerald-500 text-emerald-400`}>
              <Upload className="w-3.5 h-3.5" /> Import Full or Selective (.json)
              <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportFile} />
            </label>
          </div>
        </div>

        <div className={`rounded-xl border p-4 space-y-2.5 ${bdr}`}>
          <div className="font-extrabold text-cyan-400">2. Selective Config Export</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {(
              [
                ['sound', 'UI Sound Level'],
                ['masterRules', 'Master Rules'],
                ['hqOffices', 'HQ & Branches'],
                ['templates', 'Letter Templates'],
                ['minWages', 'Min Wages Table'],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sel[k]}
                  onChange={(e) => setSel((p) => ({ ...p, [k]: e.target.checked }))}
                />
                <span>{lbl}</span>
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={handleSelectiveExport}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 font-bold cursor-pointer ${bdr} text-cyan-400 hover:border-cyan-500`}
          >
            <Download className="w-3.5 h-3.5" /> Export Selected Config (.json)
          </button>
        </div>

        <div className="rounded-xl border border-rose-500/35 bg-rose-500/5 p-4 space-y-2.5">
          <div className="font-extrabold text-rose-400 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" /> 3. Workspace Reset (Super Admin Only)
          </div>
          <div className="flex flex-wrap gap-2">
            {confirmAction === 'demo' ? (
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setConfirmAction('none');
                  onClose();
                }}
                onBlur={() => setConfirmAction('none')}
                className="rounded-xl bg-amber-600 px-3.5 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Reset to Demo Seed?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAction('demo')}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" /> Restore Demo Seed
              </button>
            )}

            {confirmAction === 'clean' ? (
              <button
                type="button"
                onClick={() => {
                  clearAllData();
                  setConfirmAction('none');
                  onClose();
                }}
                onBlur={() => setConfirmAction('none')}
                className="rounded-xl bg-rose-600 px-3.5 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Wipe All Data?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAction('clean')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 px-3.5 py-2 font-bold text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Start Clean Slate
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
