import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Search, Send, ShieldAlert } from 'lucide-react';
import type { PayrollCycle } from '../../types/hrms.types';
import {
  makePublishKey,
  usePayslipPublishStore,
  type PayslipPublishMode,
} from '../../services/payslipPublish.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../ui/Modal';

export interface PublishClientRow {
  id: string;
  name: string;
  isLocked: boolean;
  headcount: number;
}

interface PayslipPublishControlModalProps {
  dark: boolean;
  cycle: PayrollCycle;
  scope: 'associates' | 'coreTeam';
  clientRows?: PublishClientRow[];
  isCoreLocked?: boolean;
  coreHeadcount?: number;
  onClose: () => void;
}

type PendingConfirm =
  | { kind: 'mode'; nextMode: PayslipPublishMode; keyword: string; summary: string }
  | { kind: 'scope'; scopeId: string; scopeName: string; publish: boolean; keyword: string; summary: string };

export const PayslipPublishControlModal: React.FC<PayslipPublishControlModalProps> = ({
  dark,
  cycle,
  scope,
  clientRows = [],
  isCoreLocked = false,
  coreHeadcount = 0,
  onClose,
}) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const { publishState, setPublishMode, setScopePublished } = usePayslipPublishStore();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const canControl =
    activeUser.role === 'Super Admin' ||
    activeUser.role === 'HR Head' ||
    activeUser.role === 'Finance Checker';

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [typedWord, setTypedWord] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [lockFilter, setLockFilter] = useState<'ALL' | 'LOCKED' | 'DRAFT'>('ALL');

  const executeConfirmed = (): void => {
    if (!pendingConfirm) return;
    if (typedWord.trim().toUpperCase() !== pendingConfirm.keyword) return;

    if (pendingConfirm.kind === 'mode') {
      setPublishMode(pendingConfirm.nextMode);
      logAudit(
        activeUser.fullName,
        `Changed Payslip Publishing Mode to ${
          pendingConfirm.nextMode === 'auto_on_lock'
            ? 'Auto-Publish After Payroll Lock'
            : 'Manual Publish (Strict Hard Confirm)'
        }`
      );
      toast(
        'Payslip Policy Updated',
        pendingConfirm.nextMode === 'auto_on_lock'
          ? 'Auto-Publish active: payslips publish ONLY for clients whose payroll is Locked.'
          : 'Manual Publish active: locked payslips remain hidden until explicitly published.'
      );
    } else {
      setScopePublished(cycle, pendingConfirm.scopeId, pendingConfirm.publish, activeUser.fullName);
      logAudit(
        activeUser.fullName,
        `${pendingConfirm.publish ? 'Published' : 'Unpublished'} ${cycle} payslips for ${pendingConfirm.scopeName}`
      );
      toast(
        pendingConfirm.publish ? 'Payslips Published to Portal' : 'Payslips Hidden from Portal',
        `${pendingConfirm.scopeName} (${cycle}) updated.`
      );
    }
    setPendingConfirm(null);
    setTypedWord('');
  };

  const lockedClientsCount = clientRows.filter((r) => r.isLocked).length;
  const filteredClientRows = clientRows.filter((r) => {
    if (lockFilter === 'LOCKED' && !r.isLocked) return false;
    if (lockFilter === 'DRAFT' && r.isLocked) return false;
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q);
  });

  return (
    <Modal
      title={`Payslip Publishing Restriction & Control — ${cycle}`}
      subtitle="Critical Governance Gate • Controls ESS visibility for Associate & Core Team Payslips"
      onClose={onClose}
      dark={dark}
      size="lg"
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-1.5 text-rose-200">
          <div className="font-extrabold flex items-center gap-1.5 text-rose-300">
            <ShieldAlert className="w-4 h-4 shrink-0" /> Strict Payroll &amp; Payslip Governance Policy
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
            <li>
              Payslips can <strong>never</strong> be published for an unlocked / draft payroll cycle.
            </li>
            <li>
              In <strong>Auto-Publish</strong> mode, payslips go live <strong>strictly for the specific client(s) whose payroll is Locked</strong> (unlocked clients stay hidden).
            </li>
            <li>
              <strong>Unlocking a Locked Payroll is a Last Resort:</strong> Handle post-lock corrections via <strong>Bulk Arrears</strong> or <strong>Retro Arrears</strong> in the next cycle whenever possible.
            </li>
          </ul>
        </div>

        <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-extrabold text-indigo-400">1. Global Payslip Publishing Mode</div>
            <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
              Active: {publishState.mode === 'auto_on_lock' ? 'Auto-Publish on Lock' : 'Manual Publish'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={!canControl || publishState.mode === 'auto_on_lock'}
              onClick={() => {
                setTypedWord('');
                setPendingConfirm({
                  kind: 'mode',
                  nextMode: 'auto_on_lock',
                  keyword: 'AUTO',
                  summary:
                    'Switch to Auto-Publish After Payroll Lock (payslips immediately show in ESS only for locked clients / locked Core Team cycles).',
                });
              }}
              className={`rounded-xl border p-3 text-left transition ${
                publishState.mode === 'auto_on_lock'
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                  : `${bdr} hover:border-indigo-500/50 cursor-pointer disabled:opacity-50`
              }`}
            >
              <div className="font-extrabold flex items-center justify-between gap-2">
                <span>Auto-Publish After Payroll Lock</span>
                {publishState.mode === 'auto_on_lock' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <div className={`text-[10px] mt-1 ${muted}`}>
                Automatically publishes payslips ONLY for clients whose payroll status is Locked. Draft/Verified clients stay hidden.
              </div>
            </button>

            <button
              type="button"
              disabled={!canControl || publishState.mode === 'manual'}
              onClick={() => {
                setTypedWord('');
                setPendingConfirm({
                  kind: 'mode',
                  nextMode: 'manual',
                  keyword: 'MANUAL',
                  summary:
                    'Switch to Manual Publish Only (even locked cycles remain hidden in ESS until explicitly published with hard confirmation).',
                });
              }}
              className={`rounded-xl border p-3 text-left transition ${
                publishState.mode === 'manual'
                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-200'
                  : `${bdr} hover:border-amber-500/50 cursor-pointer disabled:opacity-50`
              }`}
            >
              <div className="font-extrabold flex items-center justify-between gap-2">
                <span>Manual Publish (Strict Gate)</span>
                {publishState.mode === 'manual' && <CheckCircle2 className="w-4 h-4 text-amber-400" />}
              </div>
              <div className={`text-[10px] mt-1 ${muted}`}>
                Locks payroll first, then holds all payslips hidden until HR / Finance triggers Manual Publish with typed confirmation.
              </div>
            </button>
          </div>
        </div>

        <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-extrabold text-cyan-400">
              2. {scope === 'associates' ? `Client-Wise Payslip Status (${lockedClientsCount}/${clientRows.length} Locked)` : `Core Team Payslip Status (${cycle})`}
            </div>
            <span className={`text-[10px] ${muted}`}>
              {publishState.mode === 'auto_on_lock'
                ? 'Controlled automatically by Payroll Lock'
                : 'Manual Publish enabled for Locked rows only'}
            </span>
          </div>

          {scope === 'coreTeam' ? (
            (() => {
              const stamp = publishState.manualPublished[makePublishKey(cycle, 'CORE')];
              const isPublished =
                isCoreLocked && (publishState.mode === 'auto_on_lock' || Boolean(stamp));
              return (
                <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <div>
                    <div className="font-bold">Apxio Core Team ({coreHeadcount} Staff)</div>
                    <div className={`text-[10px] ${muted}`}>
                      Payroll Status: <strong>{isCoreLocked ? 'Locked' : 'Draft (Not Locked)'}</strong>
                      {stamp ? ` • Manually Published ${stamp.publishedAt} by ${stamp.publishedBy}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        isPublished
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {isPublished ? 'Published in ESS' : isCoreLocked ? 'Hidden (Awaiting Publish)' : 'Hidden (Draft)'}
                    </span>
                    {publishState.mode === 'manual' && (
                      <button
                        type="button"
                        disabled={!canControl || !isCoreLocked}
                        onClick={() => {
                          setTypedWord('');
                          setPendingConfirm({
                            kind: 'scope',
                            scopeId: 'CORE',
                            scopeName: 'Apxio Core Team',
                            publish: !isPublished,
                            keyword: isPublished ? 'HIDE' : 'PUBLISH',
                            summary: isPublished
                              ? `Hide ${cycle} Core Team payslips from Core Team ESS.`
                              : `Publish ${cycle} Core Team payslips to all ${coreHeadcount} Core Team members in ESS.`,
                          });
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isPublished ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'
                        }`}
                      >
                        {isPublished ? <Lock className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                        {!isCoreLocked ? 'Lock Payroll First' : isPublished ? 'Unpublish' : 'Publish Payslips'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
                  <input
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Search client name..."
                    className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['ALL', `All (${clientRows.length})`],
                      ['LOCKED', `Locked (${lockedClientsCount})`],
                      ['DRAFT', `Draft (${clientRows.length - lockedClientsCount})`],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setLockFilter(k)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold cursor-pointer ${
                        lockFilter === k ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {filteredClientRows.length === 0 ? (
                  <div className={`rounded-xl border border-dashed p-4 text-center text-[11px] ${bdr} ${muted}`}>
                    No clients match "{clientSearch || lockFilter}".
                  </div>
                ) : (
                filteredClientRows.map((row) => {
                const stamp = publishState.manualPublished[makePublishKey(cycle, row.id)];
                const isPublished =
                  row.isLocked && (publishState.mode === 'auto_on_lock' || Boolean(stamp));
                return (
                  <div
                    key={row.id}
                    className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{row.name}</div>
                      <div className={`text-[10px] ${muted}`}>
                        {row.headcount} associates • Payroll:{' '}
                        <strong className={row.isLocked ? 'text-emerald-400' : 'text-amber-300'}>
                          {row.isLocked ? 'Locked' : 'Draft / Open'}
                        </strong>
                        {stamp && publishState.mode === 'manual' ? ` • Published ${stamp.publishedAt}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isPublished
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-slate-500/20 text-slate-300'
                        }`}
                      >
                        {isPublished ? 'Published' : 'Hidden'}
                      </span>
                      {publishState.mode === 'manual' && (
                        <button
                          type="button"
                          disabled={!canControl || !row.isLocked}
                          onClick={() => {
                            setTypedWord('');
                            setPendingConfirm({
                              kind: 'scope',
                              scopeId: row.id,
                              scopeName: row.name,
                              publish: !isPublished,
                              keyword: isPublished ? 'HIDE' : 'PUBLISH',
                              summary: isPublished
                                ? `Hide ${cycle} payslips for ${row.name} from Associate ESS.`
                                : `Publish ${cycle} payslips for ${row.name} (${row.headcount} associates) to Associate ESS.`,
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            isPublished ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'
                          }`}
                        >
                          {!row.isLocked ? 'Lock First' : isPublished ? 'Hide' : 'Publish'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              }))}
              </div>
            </div>
          )}
        </div>

        {pendingConfirm && (
          <div className="rounded-xl border border-amber-500/60 bg-amber-500/10 p-4 space-y-3">
            <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" /> Hard Confirmation Required
            </div>
            <p className="text-xs text-amber-100">{pendingConfirm.summary}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={typedWord}
                onChange={(e) => setTypedWord(e.target.value)}
                placeholder={`Type ${pendingConfirm.keyword} to confirm`}
                className={`flex-1 min-w-[200px] rounded-xl border px-3 py-2 font-mono text-xs uppercase ${inp}`}
              />
              <button
                type="button"
                onClick={() => {
                  setPendingConfirm(null);
                  setTypedWord('');
                }}
                className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={typedWord.trim().toUpperCase() !== pendingConfirm.keyword}
                onClick={executeConfirmed}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 font-bold text-white cursor-pointer"
              >
                Confirm {pendingConfirm.keyword}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};