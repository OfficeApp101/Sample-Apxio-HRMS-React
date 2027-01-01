// ============================================================================
// Apxio HRMS — Enterprise Client Payroll Lock Manager Modal (Phase F4)
// Company: Apxio PeopleTech Pvt Ltd
// Extracted from PayrollEngineView.tsx with O(1) headcountByClientId lookup
// to scale cleanly to 2,500+ staffing clients.
// ============================================================================

import React, { useMemo, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import type { ClientAccount, PayrollCycle, PayrollCycleStatus } from '../../types/hrms.types';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export interface ClientLockManagerModalProps {
  dark: boolean;
  activeCycle: PayrollCycle;
  clients: ClientAccount[];
  headcountByClientId: Map<string, number>;
  clientLockSummary: { total: number; locked: number; verified: number; draft: number };
  isSuperAdmin: boolean;
  isCycleLocked: boolean;
  canLockPayroll: boolean;
  getClientCycleStatus: (clientId: string) => PayrollCycleStatus;
  setClientCycleStatus: (clientId: string, status: PayrollCycleStatus) => void;
  lockClientPayroll: (clientId: string, allowOverride?: boolean) => boolean;
  onSelectClientView: (clientId: string) => void;
  onOpenGateForClient: (clientId: string) => void;
  onToast: (title: string, desc: string, tone?: 'success' | 'warning') => void;
  onClose: () => void;
}

const LOCK_MGR_PAGE_SIZE = 20;

export const ClientLockManagerModal: React.FC<ClientLockManagerModalProps> = ({
  dark,
  activeCycle,
  clients,
  headcountByClientId,
  clientLockSummary,
  isSuperAdmin,
  isCycleLocked,
  canLockPayroll,
  getClientCycleStatus,
  setClientCycleStatus,
  lockClientPayroll,
  onSelectClientView,
  onOpenGateForClient,
  onToast,
  onClose,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Draft' | 'Verified' | 'Locked'>('ALL');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      const st = getClientCycleStatus(c.id);
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return `${c.name} ${c.clientCode ?? ''} ${c.state} ${c.gstin}`.toLowerCase().includes(q);
    });
  }, [clients, getClientCycleStatus, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / LOCK_MGR_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedClients = filteredClients.slice(
    (safePage - 1) * LOCK_MGR_PAGE_SIZE,
    safePage * LOCK_MGR_PAGE_SIZE
  );

  return (
    <Modal
      title={`Client Payroll Lock Manager — ${activeCycle}`}
      subtitle={`Locked: ${clientLockSummary.locked} • Verified: ${clientLockSummary.verified} • Draft: ${clientLockSummary.draft} (${clientLockSummary.total} total clients)`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-4xl"
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search client name, code, state..."
                className={`w-56 rounded-lg border pl-8 pr-2.5 py-1.5 text-xs outline-none ${inp}`}
              />
            </div>
            <select
              aria-label="Filter Clients by Lock Status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | 'Draft' | 'Verified' | 'Locked');
                setPage(1);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inp}`}
            >
              <option value="ALL">All Statuses ({clientLockSummary.total})</option>
              <option value="Draft">Draft ({clientLockSummary.draft})</option>
              <option value="Verified">Verified ({clientLockSummary.verified})</option>
              <option value="Locked">Locked ({clientLockSummary.locked})</option>
            </select>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-indigo-300">{selectedIds.length} selected:</span>
              <button
                type="button"
                onClick={() => {
                  const count = selectedIds.length;
                  selectedIds.forEach((cid) => setClientCycleStatus(cid, 'Verified'));
                  setSelectedIds([]);
                  onToast('Clients Verified', `Marked ${count} client(s) Verified.`);
                }}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                Verify
              </button>
              {canLockPayroll && (
                <button
                  type="button"
                  onClick={() => {
                    const totalSel = selectedIds.length;
                    let okCnt = 0;
                    selectedIds.forEach((cid) => {
                      if (lockClientPayroll(cid, false)) okCnt += 1;
                    });
                    setSelectedIds([]);
                    onToast('Bulk Lock Complete', `Locked ${okCnt} of ${totalSel} client(s).`);
                  }}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  Lock
                </button>
              )}
              <button
                type="button"
                disabled={!isSuperAdmin || isCycleLocked}
                title={isSuperAdmin ? 'Super Admin: Unlock selected clients' : 'Super Admin Only'}
                onClick={() => {
                  if (!isSuperAdmin) return;
                  const count = selectedIds.length;
                  selectedIds.forEach((cid) => setClientCycleStatus(cid, 'Draft'));
                  setSelectedIds([]);
                  onToast('Clients Unlocked', `Reopened ${count} client(s) in Draft.`, 'warning');
                }}
                className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                Unlock
              </button>
            </div>
          )}
        </div>

        <div className={`rounded-xl border overflow-hidden ${bdr}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-3 py-2.5 w-8">
                    <input
                      type="checkbox"
                      checked={
                        pagedClients.length > 0 &&
                        pagedClients.every((c) => selectedIds.includes(c.id))
                      }
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? pagedClients.map((c) => c.id) : [])
                      }
                    />
                  </th>
                  <th className="px-3 py-2.5">Client &amp; State</th>
                  <th className="px-3 py-2.5 text-right">Headcount</th>
                  <th className="px-3 py-2.5">Lock Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {pagedClients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`px-4 py-8 text-center ${muted}`}>
                      No clients match your search or status filter.
                    </td>
                  </tr>
                ) : (
                  pagedClients.map((cli) => {
                    const st = getClientCycleStatus(cli.id);
                    const hc = headcountByClientId.get(cli.id) ?? 0;
                    return (
                      <tr key={cli.id} className="hover:bg-indigo-500/5">
                        <td className="pl-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(cli.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, cli.id]
                                  : prev.filter((id) => id !== cli.id)
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold">
                            {cli.name}{' '}
                            {cli.clientCode && (
                              <span className={`font-mono text-[10px] ${muted}`}>({cli.clientCode})</span>
                            )}
                          </div>
                          <div className={`text-[10px] ${muted}`}>
                            {cli.state} • Cut-Off Day {cli.attendanceCycleStartDay ?? 1}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold">{hc}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              st === 'Locked'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : st === 'Verified'
                                ? 'bg-cyan-500/15 text-cyan-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {st === 'Locked' && <Lock className="w-2.5 h-2.5" />}
                            {st}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectClientView(cli.id)}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-indigo-500 text-indigo-300`}
                            >
                              View Payroll
                            </button>
                            {st !== 'Locked' ? (
                              <button
                                type="button"
                                disabled={!canLockPayroll}
                                onClick={() => onOpenGateForClient(cli.id)}
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                Lock
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!isSuperAdmin || isCycleLocked}
                                title={isSuperAdmin ? 'Super Admin: Unlock client payroll' : 'Super Admin Only'}
                                onClick={() => {
                                  if (!isSuperAdmin) return;
                                  setClientCycleStatus(cli.id, 'Draft');
                                }}
                                className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                {isSuperAdmin ? 'Unlock' : 'Locked'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-[11px]">
            <span className={muted}>
              Page {safePage} of {totalPages} ({filteredClients.length} clients)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
              >
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
