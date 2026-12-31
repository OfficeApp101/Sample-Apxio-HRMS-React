import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { Associate, IndianState } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { addMonths, downloadFile, daysUntil } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NextBestActionBanner, type NextBestActionItem } from '../../components/ui/NextBestActionBanner';
import { NumberInput } from '../../components/ui/NumberInput';
import {
  getClraStateThreshold,
  useClraLicences,
  type ClraSiteLicence,
} from '../../services/ops.store';

interface SiteComplianceRow {
  siteKey: string;
  clientId: string;
  clientName: string;
  locationLabel: string;
  state: IndianState;
  activeHeadcount: number;
  threshold: number;
  licence: ClraSiteLicence | null;
  daysToExpiry: number | null;
  status: 'Compliant' | 'Under Threshold' | 'Licence Required' | 'Cap Exceeded' | 'Expiring ≤60d' | 'Expired';
}

export const ClraLicencesPanel: React.FC<{
  dark: boolean;
  scopedAssociates?: Associate[];
  compScope?: 'all' | 'associates' | 'coreTeam';
  scopeLabel?: string;
}> = ({ dark, scopedAssociates, compScope }) => {
  const { clients, associates, activeUser, logAudit, toast } = useWorkspace();
  const { licences, upsertLicence } = useClraLicences();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'ALERTS'>('ALL');
  const [editModal, setEditModal] = useState<ClraSiteLicence | null>(null);
  const [modalTouched, setModalTouched] = useState(false);

  const siteRows = useMemo<SiteComplianceRow[]>(() => {
    const map = new Map<
      string,
      { clientId: string; clientName: string; locationLabel: string; state: IndianState; activeHeadcount: number }
    >();

    clients
      .filter((c) => c.status !== 'Exited')
      .forEach((c) => {
        c.workLocations.forEach((loc) => {
          const key = `${c.id}::${loc.label.trim().toLowerCase()}`;
          if (!map.has(key)) {
            map.set(key, {
              clientId: c.id,
              clientName: c.name,
              locationLabel: loc.label,
              state: loc.state,
              activeHeadcount: 0,
            });
          }
        });
      });

    const effectiveAssociates = compScope === 'coreTeam' ? [] : (scopedAssociates ?? associates);
    effectiveAssociates
      .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
      .forEach((a) => {
        const locLbl = a.location?.trim() || 'Main Site';
        const key = `${a.clientId}::${locLbl.toLowerCase()}`;
        const existing = map.get(key);
        if (existing) {
          existing.activeHeadcount += 1;
        } else {
          map.set(key, {
            clientId: a.clientId,
            clientName: a.clientName,
            locationLabel: locLbl,
            state: a.state,
            activeHeadcount: 1,
          });
        }
      });

    return Array.from(map.entries())
      .map(([siteKey, info]) => {
        const threshold = getClraStateThreshold(info.state);
        const licence =
          licences.find(
            (l) =>
              l.clientId === info.clientId &&
              l.locationLabel.trim().toLowerCase() === info.locationLabel.trim().toLowerCase()
          ) ?? null;
        const dExp = licence ? daysUntil(licence.expiryDate) : null;

        let status: SiteComplianceRow['status'] = 'Under Threshold';
        if (licence) {
          if (dExp !== null && dExp < 0) status = 'Expired';
          else if (info.activeHeadcount > licence.maxHeadcountCap) status = 'Cap Exceeded';
          else if (dExp !== null && dExp <= 60) status = 'Expiring ≤60d';
          else status = 'Compliant';
        } else if (info.activeHeadcount >= threshold) {
          status = 'Licence Required';
        }

        return {
          siteKey,
          ...info,
          threshold,
          licence,
          daysToExpiry: dExp,
          status,
        };
      })
      .sort((a, b) => b.activeHeadcount - a.activeHeadcount);
  }, [clients, associates, scopedAssociates, compScope, licences]);

  const alertRows = useMemo(
    () =>
      siteRows.filter(
        (r) =>
          r.status === 'Licence Required' ||
          r.status === 'Cap Exceeded' ||
          r.status === 'Expiring ≤60d' ||
          r.status === 'Expired'
      ),
    [siteRows]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return siteRows.filter((r) => {
      if (filterMode === 'ALERTS' && !alertRows.some((a) => a.siteKey === r.siteKey)) {
        return false;
      }
      if (!q) return true;
      return `${r.clientName} ${r.locationLabel} ${r.state} ${r.licence?.formVILicenceNo ?? ''} ${r.status}`
        .toLowerCase()
        .includes(q);
    });
  }, [siteRows, alertRows, search, filterMode]);

  const nbaItems = useMemo<NextBestActionItem[]>(() => {
    if (alertRows.length === 0) return [];
    const critical = alertRows.some(
      (r) => r.status === 'Expired' || r.status === 'Cap Exceeded' || r.status === 'Licence Required'
    );
    return [
      {
        id: 'nba-clra-alerts',
        severity: critical ? 'critical' : 'warning',
        title: `${alertRows.length} CLRA Site Licence Alert${alertRows.length === 1 ? '' : 's'}`,
        description:
          'One or more active client sites have crossed State CLRA thresholds, exceeded headcount cap, or are expiring within 60 days.',
        ctaLabel: filterMode === 'ALERTS' ? 'Show All Sites' : 'Filter Action Needed',
        onAction: () => setFilterMode(filterMode === 'ALERTS' ? 'ALL' : 'ALERTS'),
      },
    ];
  }, [alertRows, filterMode]);

  const openLicenceModal = (row: SiteComplianceRow): void => {
    const today = getTodayIso();
    setModalTouched(false);
    setEditModal(
      row.licence
        ? { ...row.licence }
        : {
            id: `clra-${Date.now()}`,
            clientId: row.clientId,
            clientName: row.clientName,
            locationLabel: row.locationLabel,
            state: row.state,
            formVNumber: '',
            formVILicenceNo: '',
            maxHeadcountCap: Math.max(row.threshold, Math.ceil((row.activeHeadcount + 10) / 10) * 10),
            validFrom: today,
            expiryDate: addMonths(today, 12),
            remarks: '',
          }
    );
  };

  const exportFormXXIV = (): void => {
    const header =
      'PrincipalEmployer,WorkSite,State,CLRA_Threshold,ActiveWorkers,FormV_Ref,FormVI_LicenceNo,HeadcountCap,ValidFrom,ExpiryDate,ComplianceStatus';
    const body = visibleRows.map((r) =>
      [
        `"${r.clientName.replace(/"/g, '""')}"`,
        `"${r.locationLabel.replace(/"/g, '""')}"`,
        r.state,
        r.threshold,
        r.activeHeadcount,
        `"${r.licence?.formVNumber ?? ''}"`,
        `"${r.licence?.formVILicenceNo ?? ''}"`,
        r.licence?.maxHeadcountCap ?? 0,
        r.licence?.validFrom ?? '',
        r.licence?.expiryDate ?? '',
        r.status,
      ].join(',')
    );
    downloadFile(
      `Apxio_CLRA_FormXXIV_Site_Register_${getTodayIso()}.csv`,
      [header, ...body].join('\r\n'),
      'text/csv'
    );
    toast('Form XXIV Register Exported', `Exported ${visibleRows.length} client site CLRA records.`);
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-4 text-xs">
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div>
          <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" /> CLRA Labour Licence &amp; Site Headcount Compliance
          </div>
          <p className={`text-[11px] mt-0.5 ${muted}`}>
            Monitors live headcount per Client Site against State CLRA thresholds (20/50 workers), Form V → Form VI Licences, headcount caps &amp; 60-day renewal alerts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportFormXXIV}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Export Form XXIV (.csv)
          </button>
        </div>
      </div>

      {nbaItems.length > 0 && <NextBestActionBanner dark={dark} items={nbaItems} />}

      <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 ${card}`}>
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client, site, state or Form VI Licence No..."
            className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
          />
        </div>
        <div className={`inline-flex rounded-xl border p-0.5 ${bdr}`}>
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`rounded-lg px-3 py-1 font-bold cursor-pointer ${
              filterMode === 'ALL' ? 'bg-indigo-600 text-white' : muted
            }`}
          >
            All Sites ({siteRows.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('ALERTS')}
            className={`rounded-lg px-3 py-1 font-bold cursor-pointer ${
              filterMode === 'ALERTS' ? 'bg-rose-600 text-white' : muted
            }`}
          >
            Action Needed ({alertRows.length})
          </button>
        </div>
      </div>

      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className="overflow-x-auto max-h-[60vh]">
          <table className="w-full text-left text-xs">
            <thead
              className={`sticky top-0 z-10 border-b text-[11px] font-bold uppercase tracking-wider ${bdr} ${
                dark ? 'bg-slate-900/95 text-slate-400' : 'bg-slate-100/95 text-slate-600'
              }`}
            >
              <tr>
                <th className="px-4 py-3">Principal Employer &amp; Site</th>
                <th className="px-3 py-3">State (Threshold)</th>
                <th className="px-3 py-3 text-right">Active / Cap</th>
                <th className="px-3 py-3">Form V / Form VI Licence</th>
                <th className="px-3 py-3">Validity</th>
                <th className="px-3 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className={`px-4 py-10 text-center ${muted}`}>
                    No client work sites match this filter.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => (
                  <tr key={r.siteKey} className="hover:bg-indigo-500/5">
                    <td className="px-4 py-3">
                      <div className="font-bold">{r.clientName}</div>
                      <div className={`text-[10px] ${muted}`}>{r.locationLabel}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold">{r.state}</div>
                      <div className={`font-mono text-[10px] ${muted}`}>≥{r.threshold} workers</div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      <span
                        className={`font-extrabold ${
                          r.status === 'Cap Exceeded' || r.status === 'Licence Required'
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {r.activeHeadcount}
                      </span>
                      <span className={muted}>
                        {' '}
                        / {r.licence ? r.licence.maxHeadcountCap : `${r.threshold} limit`}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px]">
                      {r.licence ? (
                        <>
                          <div className="font-bold text-indigo-400">{r.licence.formVILicenceNo || 'Pending Form VI'}</div>
                          <div className={`text-[10px] ${muted}`}>Form V: {r.licence.formVNumber || '—'}</div>
                        </>
                      ) : (
                        <span className={muted}>Not Registered</span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px]">
                      {r.licence ? (
                        <>
                          <div>{r.licence.expiryDate}</div>
                          {r.daysToExpiry !== null && (
                            <div
                              className={`font-sans text-[10px] font-bold ${
                                r.daysToExpiry < 0
                                  ? 'text-rose-400'
                                  : r.daysToExpiry <= 60
                                  ? 'text-amber-400'
                                  : muted
                              }`}
                            >
                              {r.daysToExpiry < 0
                                ? `Expired ${Math.abs(r.daysToExpiry)}d ago`
                                : `${r.daysToExpiry}d left`}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className={muted}>—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          r.status === 'Compliant'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : r.status === 'Under Threshold'
                            ? 'bg-slate-500/15 text-slate-400'
                            : r.status === 'Expiring ≤60d'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {r.status === 'Compliant' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : r.status !== 'Under Threshold' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : null}
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openLicenceModal(r)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> {r.licence ? 'Update' : 'Add Licence'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editModal && (
        <Modal
          title={`CLRA Labour Licence — ${editModal.clientName}`}
          subtitle={`${editModal.locationLabel} (${editModal.state}) • State Threshold: ${getClraStateThreshold(editModal.state)} Workers`}
          onClose={() => setEditModal(null)}
          dark={dark}
          maxW="max-w-md"
          isDirty={modalTouched}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              upsertLicence(editModal);
              logAudit(
                activeUser.fullName,
                `Updated CLRA Licence (${editModal.formVILicenceNo || 'Draft'}) for ${editModal.clientName} — ${editModal.locationLabel} (Cap ${editModal.maxHeadcountCap}, Exp ${editModal.expiryDate})`
              );
              toast('CLRA Licence Saved', `${editModal.clientName} (${editModal.locationLabel}) updated.`);
              setEditModal(null);
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Principal Employer Form V Ref</label>
                <input
                  placeholder="e.g. PE-MH-2026-014"
                  value={editModal.formVNumber}
                  onChange={(e) => {
                    setModalTouched(true);
                    setEditModal({ ...editModal, formVNumber: e.target.value });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Form VI Labour Licence No. *</label>
                <input
                  required
                  placeholder="e.g. CLRA/MH/THN/2026/882"
                  value={editModal.formVILicenceNo}
                  onChange={(e) => {
                    setModalTouched(true);
                    setEditModal({ ...editModal, formVILicenceNo: e.target.value });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Licensed Headcount Cap *</label>
                <NumberInput
                  min={1}
                  value={editModal.maxHeadcountCap}
                  onValueChange={(v) => {
                    setModalTouched(true);
                    setEditModal({ ...editModal, maxHeadcountCap: Math.max(1, v || 1) });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Valid From</label>
                <DatePicker
                  value={editModal.validFrom}
                  onChange={(iso) => {
                    setModalTouched(true);
                    setEditModal({ ...editModal, validFrom: iso });
                  }}
                  dark={dark}
                />
              </div>
              <div className="col-span-2">
                <label className={fieldLabelCls}>Licence Expiry Date *</label>
                <DatePicker
                  value={editModal.expiryDate}
                  onChange={(iso) => {
                    setModalTouched(true);
                    setEditModal({ ...editModal, expiryDate: iso });
                  }}
                  dark={dark}
                />
              </div>
              <div className="col-span-2">
                <label className={fieldLabelCls}>Remarks / Labour Commissioner Office</label>
                <input
                  placeholder="e.g. ALC Thane • Annual renewal due 30d prior"
                  value={editModal.remarks ?? ''}
                  onChange={(e) => {
                    setModalTouched(true);
                    setEditModal({ ...editModal, remarks: e.target.value });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Save Licence
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
