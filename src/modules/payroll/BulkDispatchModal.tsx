import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type { Associate } from '../../types/hrms.types';
import {
  buildDispatchBatch,
  buildFailedDispatchManualPackCsv,
  computeDispatchStats,
  useDispatchQueue,
  validateDispatchContact,
  type DispatchChannel,
  type DispatchDocKind,
} from '../../services/finance.store';
import { downloadFile } from '../../engine/formatters';
import {
  emailProvider,
  getIntegrationBaseUrl,
  isConnectorEnabled,
  smsProvider,
  whatsAppProvider,
} from '../../services/integrations.service';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export const BulkDispatchModal: React.FC<{
  dark: boolean;
  scopedAssociates: Associate[];
  selectedIds: string[];
  onClose: () => void;
}> = ({ dark, scopedAssociates, selectedIds, onClose }) => {
  const { activeCycle, activeUser, logAudit, toast } = useWorkspace();
  const { queue, updateQueue } = useDispatchQueue();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [docKind, setDocKind] = useState<DispatchDocKind>('Payslip');
  const [docTitle, setDocTitle] = useState<string>(`Monthly Payslip — ${activeCycle}`);
  const [channel, setChannel] = useState<DispatchChannel>('Email');
  const [useSelectedOnly, setUseSelectedOnly] = useState<boolean>(selectedIds.length > 0);
  const [filterFailedOnly, setFilterFailedOnly] = useState<boolean>(false);

  const targetPool = useMemo(() => {
    if (useSelectedOnly && selectedIds.length > 0) {
      const idSet = new Set(selectedIds);
      return scopedAssociates.filter((a) => idSet.has(a.id));
    }
    return scopedAssociates;
  }, [scopedAssociates, selectedIds, useSelectedOnly]);

  const stats = useMemo(() => computeDispatchStats(queue), [queue]);
  const isActionableFailure = (st: string): boolean => st === 'Failed' || st === 'Bounced';
  const visibleQueue = useMemo(
    () => (filterFailedOnly ? queue.filter((q) => isActionableFailure(q.status)) : queue),
    [queue, filterFailedOnly]
  );

  const runBatchDispatch = (): void => {
    if (targetPool.length === 0) {
      toast('No Recipients', 'Select at least one associate to dispatch.', 'warning');
      return;
    }
    const batch = buildDispatchBatch({
      associates: targetPool,
      docKind,
      docTitle: docTitle.trim() || `${docKind} — ${activeCycle}`,
      cycle: activeCycle,
      channel,
      simulateSend: true,
    });
    const bStats = computeDispatchStats(batch);
    updateQueue((prev) => [...batch, ...prev]);

    // Optional live backend-proxy delivery when VITE_API_BASE_URL is configured
    const gatewayReady = Boolean(getIntegrationBaseUrl());
    if (gatewayReady) {
      batch
        .filter((item) => item.status === 'Sent')
        .forEach((item) => {
          if (channel === 'Email' && isConnectorEnabled('conn-email')) {
            void emailProvider.send({
              to: item.recipientContact,
              subject: item.docTitle,
              bodyText: `Your ${item.docKind} for ${item.cycle} is ready in Apxio ESS.`,
            });
          } else if (channel === 'WhatsApp' && isConnectorEnabled('conn-wa')) {
            void whatsAppProvider.send({
              phoneE164: item.recipientContact,
              templateName: 'apxio_document_ready',
              variables: [item.associateName, item.docKind, item.cycle],
            });
          } else if (channel === 'SMS' && isConnectorEnabled('conn-sms')) {
            void smsProvider.send({
              phoneE164: item.recipientContact,
              dltTemplateId: 'APXIO_DOC_ALERT',
              message: `Hi ${item.associateName}, your ${item.docKind} (${item.cycle}) is ready.`,
            });
          }
        });
    }
    logAudit(
      activeUser.fullName,
      `Bulk Dispatch (${channel}): ${docTitle} — ${bStats.sent} Sent, ${bStats.failed} Failed`
    );
    toast(
      `Dispatched ${batch.length} ${docKind}(s)`,
      `${bStats.sent} Sent via ${channel}${bStats.failed > 0 ? ` • ${bStats.failed} Failed (export Manual Pack CSV)` : ''}.`,
      bStats.failed > 0 ? 'warning' : 'success'
    );
  };

  const retryFailed = (): void => {
    const ascMap = new Map(scopedAssociates.map((a) => [a.id, a]));
    let recovered = 0;
    const nowIso = new Date().toISOString();
    updateQueue((prev) =>
      prev.map((item) => {
        if (!isActionableFailure(item.status)) return item;
        const asc = ascMap.get(item.associateId);
        if (!asc) return item;
        const check = validateDispatchContact(asc, item.channel);
        if (check.valid) {
          recovered += 1;
          return {
            ...item,
            recipientContact: check.contact,
            status: 'Sent',
            attempts: item.attempts + 1,
            failureReason: undefined,
            updatedAtIso: nowIso,
          };
        }
        return {
          ...item,
          recipientContact: check.contact,
          attempts: item.attempts + 1,
          failureReason: check.error,
          updatedAtIso: nowIso,
        };
      })
    );
    logAudit(activeUser.fullName, `Retried failed dispatch rows (${recovered} recovered)`);
    toast(
      recovered > 0 ? 'Retry Recovered Rows' : 'Still Missing Contact Details',
      recovered > 0
        ? `${recovered} previously failed row(s) sent after profile update.`
        : 'Update missing Email/Mobile in Associate 360° or export Manual Pack CSV.',
      recovered > 0 ? 'success' : 'warning'
    );
  };

  return (
    <Modal
      title="Bulk Payslip & HR Letter Dispatch Queue"
      subtitle="Simulated pilot dispatch tracker • Auto-flags missing Email/Mobile as Failed with Failed-Row Manual Pack CSV"
      onClose={onClose}
      dark={dark}
      maxW="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
          <div className={`rounded-xl border p-2.5 ${bdr}`}>
            <span className={`block font-sans text-[10px] ${muted}`}>Total Queued Items</span>
            <strong className="text-sm">{stats.total}</strong>
          </div>
          <div className={`rounded-xl border p-2.5 ${bdr}`}>
            <span className={`block font-sans text-[10px] ${muted}`}>Sent</span>
            <strong className="text-sm text-emerald-400">{stats.sent}</strong>
          </div>
          <div className={`rounded-xl border p-2.5 ${bdr}`}>
            <span className={`block font-sans text-[10px] ${muted}`}>Failed (Needs Manual Pack)</span>
            <strong className={`text-sm ${stats.failed > 0 ? 'text-rose-400' : muted}`}>{stats.failed}</strong>
          </div>
          <div className={`rounded-xl border p-2.5 ${bdr}`}>
            <span className={`block font-sans text-[10px] ${muted}`}>Target Batch Size</span>
            <strong className="text-sm text-indigo-400">{targetPool.length}</strong>
          </div>
        </div>

        {/* Batch Builder */}
        <div className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end ${bdr}`}>
          <div>
            <label className="block text-[10px] font-bold mb-1">Document Type</label>
            <select
              value={docKind}
              onChange={(e) => {
                const k = e.target.value as DispatchDocKind;
                setDocKind(k);
                setDocTitle(
                  k === 'Payslip'
                    ? `Monthly Payslip — ${activeCycle}`
                    : `HR Lifecycle Letter — ${activeCycle}`
                );
              }}
              className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
            >
              <option value="Payslip">Monthly Payslip</option>
              <option value="HR Letter">HR Letter</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1">Channel</label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as DispatchChannel)}
              className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
            >
              <option value="Email">Email</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="SMS">SMS (DLT)</option>
              <option value="ESS Portal">ESS Portal</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1">Dispatch Subject / Ref</label>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
            />
          </div>
          <button
            type="button"
            disabled={targetPool.length === 0}
            onClick={runBatchDispatch}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 font-bold text-white shadow cursor-pointer disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" /> Dispatch ({targetPool.length})
          </button>
          {selectedIds.length > 0 && (
            <label className="sm:col-span-4 inline-flex items-center gap-2 text-[11px] cursor-pointer">
              <input
                type="checkbox"
                checked={useSelectedOnly}
                onChange={(e) => setUseSelectedOnly(e.target.checked)}
              />
              Send only to currently checked table rows ({selectedIds.length})
            </label>
          )}
        </div>

        {/* Queue Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold">
            <input
              type="checkbox"
              checked={filterFailedOnly}
              onChange={(e) => setFilterFailedOnly(e.target.checked)}
            />
            Show Failed Rows Only ({stats.failed})
          </label>
          <div className="flex flex-wrap gap-2">
            {stats.failed > 0 && (
              <>
                <button
                  type="button"
                  onClick={retryFailed}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                >
                  <RefreshCw className="w-3 h-3 text-cyan-400" /> Retry Failed
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pack = buildFailedDispatchManualPackCsv(queue);
                    downloadFile(pack.filename, pack.content, 'text/csv');
                    logAudit(
                      activeUser.fullName,
                      `Exported Failed Dispatch Manual Pack (${pack.rowCount} rows)`
                    );
                    toast('Manual Pack Exported', `Saved ${pack.filename} (${pack.rowCount} failed row(s)).`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Download className="w-3 h-3" /> Export Failed Manual Pack (.csv)
                </button>
              </>
            )}
            {stats.sent > 0 && (
              <button
                type="button"
                onClick={() => {
                  updateQueue((prev) => prev.filter((x) => x.status !== 'Sent'));
                  toast('Cleared Sent History', 'Kept any Failed / Queued items intact.');
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
              >
                <Trash2 className="w-3 h-3 text-rose-400" /> Clear Sent
              </button>
            )}
          </div>
        </div>

        {/* Dispatch Log Table */}
        <div className={`rounded-xl border overflow-hidden ${bdr}`}>
          <div className="max-h-60 overflow-auto">
            <table className="w-full text-left text-[11px]">
              <thead className={`sticky top-0 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                <tr>
                  <th className="px-3 py-2">Recipient</th>
                  <th className="px-2 py-2">Document &amp; Channel</th>
                  <th className="px-2 py-2">Contact Found</th>
                  <th className="px-2 py-2">Status / Note</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {visibleQueue.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`px-4 py-8 text-center ${muted}`}>
                      {filterFailedOnly
                        ? 'No failed dispatch rows — every queued item succeeded.'
                        : 'No dispatch batches run yet.'}
                    </td>
                  </tr>
                ) : (
                  visibleQueue.map((item) => (
                    <tr key={item.id} className={isActionableFailure(item.status) ? 'bg-rose-500/5' : ''}>
                      <td className="px-3 py-2">
                        <div className="font-bold">{item.associateName}</div>
                        <div className={`font-mono text-[10px] ${muted}`}>{item.empCode} • {item.clientName}</div>
                      </td>
                      <td className="px-2 py-2">
                        <div>{item.docTitle}</div>
                        <div className={`text-[10px] ${muted}`}>{item.channel} • Try #{item.attempts}</div>
                      </td>
                      <td className="px-2 py-2 font-mono text-[10px]">{item.recipientContact}</td>
                      <td className="px-2 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                            item.status === 'Delivered'
                              ? 'bg-emerald-500/25 text-emerald-300'
                              : item.status === 'Sent'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : isActionableFailure(item.status)
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {item.status}
                        </span>
                        {item.failureReason && (
                          <div className="text-[10px] text-rose-300 mt-0.5">{item.failureReason}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isActionableFailure(item.status) && (
                          <button
                            type="button"
                            onClick={() => {
                              updateQueue((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? { ...x, status: 'Sent', failureReason: 'Manually dispatched', updatedAtIso: new Date().toISOString() }
                                    : x
                                )
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Mark Sent
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
};