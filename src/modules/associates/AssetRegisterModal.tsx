import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { csvQuote, downloadFile, inr } from '../../engine/formatters';
import {
  buildAssetCustodyCertificateText,
  computeDepreciatedRecoveryValue,
  parseBulkAssetsCsv,
} from '../../engine/assetLifecycle.engine';
import {
  ASSET_CATEGORIES,
  useIssuedAssets,
  type AssetCategory,
  type AssetStatus,
  type IssuedAsset,
} from '../../services/ops.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker, formatPrettyDate } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import { SuperAdminDeleteButton } from '../../components/shared/SuperAdminDeleteButton';
import { canDeleteRecord } from '../../config/rbac.config';
export const AssetRegisterModal: React.FC<{
  dark: boolean;
  onClose: () => void;
}> = ({ dark, onClose }) => {
  const { associates, agencyProfile, activeUser, logAudit, toast } = useWorkspace();
  const { assets, updateAssets } = useIssuedAssets();
  const { bdr, muted, inp } = getThemeClasses(dark);
  const confirmedAssociates = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AssetStatus>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<'ALL' | 'Agency' | 'Client'>('ALL');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCsv, setBulkCsv] = useState('EmpCode,OwnerType,Category,ItemName,SerialNo,IssueDate,AssetValue\n');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    associateId: string;
    category: AssetCategory;
    itemName: string;
    serialOrTagNo: string;
    issueDate: string;
    assetValue: number;
    ownerType: 'Agency' | 'Client';
    conditionOnIssue: 'New' | 'Good' | 'Minor Wear';
    notes: string;
  }>({
    associateId: confirmedAssociates[0]?.id ?? '',
    category: 'Laptop / IT Hardware',
    itemName: '',
    serialOrTagNo: '',
    issueDate: getTodayIso(),
    assetValue: 45_000,
    ownerType: 'Agency',
    conditionOnIssue: 'Good',
    notes: '',
  });
  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (ownerFilter !== 'ALL' && (a.ownerType ?? 'Agency') !== ownerFilter) return false;
      if (!q) return true;
      return `${a.associateName} ${a.empCode} ${a.clientName} ${a.itemName} ${a.serialOrTagNo} ${a.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [assets, search, statusFilter]);
  const unreturnedValue = assets
    .filter((a) => a.status !== 'Returned')
    .reduce((s, a) => s + a.assetValue, 0);
  const resetForm = (): void => {
    setEditingId(null);
    setForm({
      associateId: confirmedAssociates[0]?.id ?? '',
      category: 'Laptop / IT Hardware',
      itemName: '',
      serialOrTagNo: '',
      issueDate: getTodayIso(),
      assetValue: 45_000,
      ownerType: 'Agency',
      conditionOnIssue: 'Good',
      notes: '',
    });
  };
  const handleSave = (e: React.FormEvent): void => {
    e.preventDefault();
    const asc =
      confirmedAssociates.find((a) => a.id === form.associateId) ?? confirmedAssociates[0];
    if (!asc) {
      toast('No Confirmed Associates', 'Confirm an associate in Associate 360° first.', 'warning');
      return;
    }
    if (!form.itemName.trim() || !form.serialOrTagNo.trim()) {
      toast('Missing Details', 'Item Name and Serial / Tag No. are required.', 'warning');
      return;
    }
    if (editingId) {
      updateAssets((prev) =>
        prev.map((a) =>
          a.id === editingId
            ? {
                ...a,
                category: form.category,
                itemName: form.itemName.trim(),
                serialOrTagNo: form.serialOrTagNo.trim().toUpperCase(),
                issueDate: form.issueDate,
                assetValue: Math.max(0, Number(form.assetValue) || 0),
                ownerType: form.ownerType,
                conditionOnIssue: form.conditionOnIssue,
                notes: form.notes.trim() || undefined,
              }
            : a
        )
      );
      toast('Asset Updated', `Saved changes for ${form.itemName}.`);
      resetForm();
      return;
    }
    const created: IssuedAsset = {
      id: `ast-${Date.now()}`,
      associateId: asc.id,
      empCode: asc.empCode,
      associateName: asc.fullName,
      clientId: asc.clientId,
      clientName: asc.clientName,
      category: form.category,
      itemName: form.itemName.trim(),
      serialOrTagNo: form.serialOrTagNo.trim().toUpperCase(),
      issueDate: form.issueDate || getTodayIso(),
      assetValue: Math.max(0, Number(form.assetValue) || 0),
      status: 'Issued',
      ownerType: form.ownerType,
      conditionOnIssue: form.conditionOnIssue,
      notes: form.notes.trim() || undefined,
    };
    updateAssets((prev) => [created, ...prev]);
    logAudit(
      activeUser.fullName,
      `Issued ${created.category}: ${created.itemName} (${created.serialOrTagNo}) to ${asc.fullName}`
    );
    toast('Asset Issued', `${created.itemName} (${inr(created.assetValue)}) logged for ${asc.fullName}.`);
    resetForm();
  };
  const setStatus = (asset: IssuedAsset, nextStatus: AssetStatus): void => {
    updateAssets((prev) =>
      prev.map((a) =>
        a.id === asset.id
          ? {
              ...a,
              status: nextStatus,
              returnDate: nextStatus === 'Returned' ? getTodayIso() : undefined,
            }
          : a
      )
    );
    logAudit(
      activeUser.fullName,
      `Marked asset ${asset.itemName} (${asset.serialOrTagNo}) for ${asset.associateName} as ${nextStatus}`
    );
    toast(
      `Asset Marked ${nextStatus}`,
      `${asset.itemName} (${asset.associateName}) updated.`,
      nextStatus === 'Damaged / Lost' ? 'warning' : 'success'
    );
  };
  const exportCsv = (): void => {
    if (filteredAssets.length === 0) {
      toast('No Assets', 'Issue at least one asset to export.', 'warning');
      return;
    }
    const header =
      'EmpCode,AssociateName,Client,Category,ItemName,SerialOrTagNo,IssueDate,ReturnDate,ValueINR,Status,Notes';
    const rows = filteredAssets.map((a) =>
      [
        csvQuote(a.empCode),
        csvQuote(a.associateName),
        csvQuote(a.clientName),
        csvQuote(a.category),
        csvQuote(a.itemName),
        csvQuote(a.serialOrTagNo),
        csvQuote(a.issueDate),
        csvQuote(a.returnDate ?? ''),
        a.assetValue,
        csvQuote(a.status),
        csvQuote(a.notes ?? ''),
      ].join(',')
    );
    downloadFile(
      `Apxio_Asset_Register_${getTodayIso()}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
    toast('Asset Register Exported', `Downloaded ${filteredAssets.length} asset row(s).`);
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  return (
    <Modal
      title="Asset & Uniform Issuance Register"
      subtitle={`Track Laptops, ID Badges, SIMs & Uniform Kits • Unreturned Exposure: ${inr(unreturnedValue)} (Auto-Linked to F&F 6-Dept NOC)`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Issue / Edit Asset Form */}
        {confirmedAssociates.length === 0 ? (
          <div className={`rounded-xl border border-dashed p-5 text-center text-xs ${bdr} ${muted}`}>
            Confirm at least one associate in Associate 360° before issuing assets or uniform kits.
          </div>
        ) : (
          <form onSubmit={handleSave} className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-cyan-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                {editingId ? 'Edit Issued Asset' : 'Issue Asset / Uniform / Badge'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={fieldLabelCls}>Associate *</label>
                <select
                  disabled={Boolean(editingId)}
                  value={form.associateId}
                  onChange={(e) => setForm({ ...form, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {confirmedAssociates.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.empCode}) — {a.clientName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Asset Category *</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value as AssetCategory })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {ASSET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Issue Date *</label>
                <DatePicker
                  value={form.issueDate}
                  onChange={(iso) => setForm({ ...form, issueDate: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Item Name / Model *</label>
                <input
                  required
                  placeholder="e.g. Dell Latitude 5440 / 2× Uniform Set"
                  value={form.itemName}
                  onChange={(e) => setForm({ ...form, itemName: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Serial No. / Tag ID *</label>
                <input
                  required
                  placeholder="e.g. DL-9921-IND / BADGE-401"
                  value={form.serialOrTagNo}
                  onChange={(e) => setForm({ ...form, serialOrTagNo: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Recovery Value (₹) *</label>
                <NumberInput
                  min={0}
                  step={100}
                  value={form.assetValue}
                  onValueChange={(__num) =>
                    setForm({ ...form, assetValue: Math.max(0, __num || 0) })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                aria-label="Asset Owner"
                value={form.ownerType}
                onChange={(e) => setForm({ ...form, ownerType: e.target.value as 'Agency' | 'Client' })}
                className={`rounded-xl border px-2.5 py-2 font-bold ${inp}`}
              >
                <option value="Agency">Owner: Agency Property</option>
                <option value="Client">Owner: Client Property</option>
              </select>
              <select
                aria-label="Condition on Issue"
                value={form.conditionOnIssue}
                onChange={(e) => setForm({ ...form, conditionOnIssue: e.target.value as 'New' | 'Good' | 'Minor Wear' })}
                className={`rounded-xl border px-2.5 py-2 ${inp}`}
              >
                <option value="New">Condition: New</option>
                <option value="Good">Condition: Good</option>
                <option value="Minor Wear">Condition: Minor Wear</option>
              </select>
              <input
                placeholder="Handover Notes (Optional)"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className={`flex-1 min-w-[160px] rounded-xl border px-3 py-2 ${inp}`}
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-4 h-4" /> {editingId ? 'Save Changes' : 'Issue Asset'}
              </button>
            </div>
          </form>
        )}
        {bulkOpen && (
          <div className={`rounded-xl border p-3 space-y-2 text-xs ${bdr}`}>
            <div className="font-bold text-cyan-400">
              Bulk Import Issued Assets (EmpCode, OwnerType [Agency/Client], Category, ItemName, SerialNo, IssueDate, AssetValue)
            </div>
            <textarea
              rows={4}
              value={bulkCsv}
              onChange={(e) => setBulkCsv(e.target.value)}
              className={`w-full rounded-xl border p-2.5 font-mono text-[11px] outline-none ${inp}`}
            />
            {(() => {
              const parsed = parseBulkAssetsCsv(bulkCsv);
              const valid = parsed.filter((r) => !r.error);
              return (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-400 font-bold">✓ {valid.length} valid row(s)</span>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setBulkOpen(false)} className={`rounded-lg border px-3 py-1 font-bold cursor-pointer ${bdr}`}>
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={valid.length === 0}
                      onClick={() => {
                        const byCode = new Map(confirmedAssociates.map((a) => [a.empCode.trim().toLowerCase(), a]));
                        const created: IssuedAsset[] = [];
                        valid.forEach((r, idx) => {
                          const asc = byCode.get(r.empCode.trim().toLowerCase());
                          if (!asc) return;
                          created.push({
                            id: `ast-blk-${Date.now()}-${idx}`,
                            associateId: asc.id,
                            empCode: asc.empCode,
                            associateName: asc.fullName,
                            clientId: asc.clientId,
                            clientName: asc.clientName,
                            category: r.category,
                            itemName: r.itemName,
                            serialOrTagNo: r.serialOrTagNo,
                            issueDate: r.issueDate,
                            assetValue: r.assetValue,
                            status: 'Issued',
                            ownerType: r.ownerType,
                            conditionOnIssue: 'Good',
                          });
                        });
                        if (created.length > 0) {
                          updateAssets((prev) => [...created, ...prev]);
                          logAudit(activeUser.fullName, `Bulk imported ${created.length} issued asset(s)`);
                          toast('Assets Imported', `Added ${created.length} asset record(s).`);
                          setBulkOpen(false);
                        } else {
                          toast('No Matching EmpCodes', 'Ensure EmpCode matches confirmed associates.', 'warning');
                        }
                      }}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1 font-bold text-white cursor-pointer"
                    >
                      Import {valid.length} Asset(s)
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
        {/* Filter & Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[180px]">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search associate, serial no. or item..."
                className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
              />
            </div>
            <select
              aria-label="Filter by Asset Owner"
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value as 'ALL' | 'Agency' | 'Client')}
              className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
            >
              <option value="ALL">All Owners</option>
              <option value="Agency">Agency Owned</option>
              <option value="Client">Client Owned</option>
            </select>
            <button
              type="button"
              onClick={() => setBulkOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${bdr} text-cyan-400`}
            >
              <Upload className="w-3.5 h-3.5" /> Bulk Import (.csv)
            </button>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AssetStatus)}
              className={`rounded-xl border px-3 py-1.5 text-xs ${inp}`}
            >
              <option value="ALL">All Statuses ({assets.length})</option>
              <option value="Issued">Issued (Active)</option>
              <option value="Returned">Returned</option>
              <option value="Damaged / Lost">Damaged / Lost</option>
            </select>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" /> Export (.csv)
          </button>
        </div>
        {/* Assets Table */}
        <div className={`rounded-xl border overflow-hidden ${bdr}`}>
          <div className="overflow-x-auto max-h-[38vh]">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-3.5 py-2.5">Associate &amp; Client</th>
                  <th className="px-3 py-2.5">Asset &amp; Serial No.</th>
                  <th className="px-3 py-2.5">Issued / Returned</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`px-4 py-8 text-center ${muted}`}>
                      No assets logged yet.
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((a) => (
                    <tr key={a.id} className="hover:bg-indigo-500/5">
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold">
                          {a.associateName}{' '}
                          <span className="font-mono font-normal text-indigo-400">({a.empCode})</span>
                        </div>
                        <div className={`text-[10px] ${muted}`}>{a.clientName}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{a.itemName}</div>
                        <div className={`font-mono text-[10px] ${muted}`}>
                          {a.category} • {a.serialOrTagNo}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        <div>{formatPrettyDate(a.issueDate)}</div>
                        {a.returnDate && (
                          <div className="text-[10px] text-emerald-400">
                            Ret: {formatPrettyDate(a.returnDate)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <div className="font-bold">{inr(a.assetValue)}</div>
                        <div className={`text-[9px] ${muted}`}>
                          Book: {inr(computeDepreciatedRecoveryValue(a).depreciatedBookValue)} • {a.ownerType ?? 'Agency'}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            downloadFile(
                              `Asset_Custody_${a.serialOrTagNo}.txt`,
                              buildAssetCustodyCertificateText(a, agencyProfile),
                              'text/plain'
                            );
                            toast('Custody Certificate Downloaded', `${a.itemName} (${a.serialOrTagNo}).`);
                          }}
                          className="text-[9px] font-sans font-bold text-cyan-400 hover:underline cursor-pointer"
                        >
                          Custody Cert
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            a.status === 'Returned'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : a.status === 'Damaged / Lost'
                              ? 'bg-rose-500/15 text-rose-400'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {a.status}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(a.id);
                              setForm({
                                associateId: a.associateId,
                                category: a.category,
                                itemName: a.itemName,
                                serialOrTagNo: a.serialOrTagNo,
                                issueDate: a.issueDate,
                                assetValue: a.assetValue,
                                ownerType: a.ownerType ?? 'Agency',
                                conditionOnIssue: a.conditionOnIssue ?? 'Good',
                                notes: a.notes ?? '',
                              });
                            }}
                            className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                            title="Edit Asset"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                          </button>
                          {a.status !== 'Returned' && (
                            <button
                              type="button"
                              onClick={() => setStatus(a, 'Returned')}
                              className="inline-flex items-center gap-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Return
                            </button>
                          )}
                          {a.status === 'Issued' && (
                            <button
                              type="button"
                              onClick={() => setStatus(a, 'Damaged / Lost')}
                              className="inline-flex items-center gap-0.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" /> Lost
                            </button>
                          )}
                          <SuperAdminDeleteButton
                            title="Delete Asset Entry (Super Admin only)"
                            onConfirmDelete={() => {
                              if (!canDeleteRecord(activeUser)) return;
                              updateAssets((p) => p.filter((x) => x.id !== a.id));
                              logAudit(`${activeUser.fullName} (${activeUser.role})`, `Deleted asset ${a.itemName} (${a.serialOrTagNo}) for ${a.associateName}`);
                              toast('Asset Deleted', `Removed ${a.itemName} from register.`, 'warning');
                            }}
                          />
                        </div>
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