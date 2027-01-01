import React, { useMemo, useRef, useState } from 'react';
import { CalendarDays, Download, Trash2, Upload } from 'lucide-react';
import type { ClientAccount } from '../../types/hrms.types';
import { downloadFile } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import {
  buildHolidayCsv,
  parseHolidayCsv,
  useClientHolidays,
} from '../../services/holidayCalendar.store';

interface Props {
  dark: boolean;
  client: ClientAccount;
  /** Pass true in Associate ESS for read-only view */
  readOnly?: boolean;
  /** Optional default site filter (e.g. associate.location in ESS) */
  defaultSite?: string;
}

const SAMPLE_CSV = [
  'Date,HolidayName,Site,Type',
  '2026-01-26,Republic Day,All Sites,Mandatory',
  '2026-03-04,Holi,All Sites,Mandatory',
  '2026-08-15,Independence Day,All Sites,Mandatory',
  '2026-10-02,Gandhi Jayanti,All Sites,Mandatory',
  '2026-11-08,Diwali,All Sites,Mandatory',
].join('\n');

export const ClientHolidayCalendarPanel: React.FC<Props> = ({
  dark,
  client,
  readOnly = false,
  defaultSite,
}) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const { holidays, saveHolidaysForClient, deleteHoliday } = useClientHolidays(client.id);

  const [currentYear] = useState<string>(() => String(new Date().getFullYear()));
  const [selectedCy, setSelectedCy] = useState<string>(currentYear);
  const [siteFilter, setSiteFilter] = useState<string>(defaultSite?.trim() || 'ALL');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [uploadMode, setUploadMode] = useState<'merge' | 'replace'>('merge');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const siteOptions = useMemo(() => {
    const set = new Set<string>(['All Sites']);
    client.workLocations.forEach((l) => {
      if (l.label?.trim()) set.add(l.label.trim());
    });
    holidays.forEach((h) => {
      if (h.site?.trim()) set.add(h.site.trim());
    });
    if (defaultSite?.trim()) set.add(defaultSite.trim());
    return Array.from(set);
  }, [client.workLocations, holidays, defaultSite]);

  const cyOptions = useMemo(() => {
    const years = new Set<string>([
      String(Number(currentYear) - 1),
      currentYear,
      String(Number(currentYear) + 1),
    ]);
    holidays.forEach((h) => {
      const yr = h.date.slice(0, 4);
      if (/^\d{4}$/.test(yr)) years.add(yr);
    });
    return Array.from(years).sort().reverse();
  }, [currentYear, holidays]);

  const visibleHolidays = useMemo(
    () =>
      holidays.filter((h) => {
        if (!h.date.startsWith(`${selectedCy}-`)) return false;
        if (siteFilter === 'ALL') return true;
        return h.site === siteFilter || h.site === 'All Sites';
      }),
    [holidays, selectedCy, siteFilter]
  );

  const mandatoryCount = visibleHolidays.filter((h) => h.type === 'Mandatory').length;
  const optionalCount = visibleHolidays.length - mandatoryCount;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text.trim()) setCsvText(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveCsv = (): void => {
    const parsed = parseHolidayCsv(csvText);
    if (parsed.length === 0) {
      toast(
        'No Valid Holidays Found',
        'Use format: YYYY-MM-DD, Holiday Name, Site, Mandatory/Optional',
        'warning'
      );
      return;
    }

    const updated = saveHolidaysForClient(client.id, parsed, uploadMode);
    const firstYear = parsed[0].date.slice(0, 4);
    if (/^\d{4}$/.test(firstYear)) setSelectedCy(firstYear);

    logAudit(
      activeUser.fullName,
      `[Holiday Calendar] ${client.name}: ${
        uploadMode === 'replace' ? 'Replaced' : 'Merged'
      } ${parsed.length} holiday(s) (Total: ${updated.length})`
    );
    toast(
      'Holiday Calendar Updated',
      `Saved ${parsed.length} holiday(s) for ${client.name}.`
    );
    setUploadOpen(false);
  };

  return (
    <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-extrabold text-cyan-400 flex items-center gap-2">
            <CalendarDays className="w-4 h-4" /> {client.name} Holiday Calendar — CY {selectedCy} (
            {visibleHolidays.length})
          </div>
          <p className={`text-[11px] mt-0.5 ${muted}`}>
            {mandatoryCount} Mandatory • {optionalCount} Optional • Synced across Client Portal, Agency Ops &amp; Associate ESS
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Calendar Year"
            value={selectedCy}
            onChange={(e) => setSelectedCy(e.target.value)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-mono font-bold outline-none ${inp}`}
          >
            {cyOptions.map((yr) => (
              <option key={yr} value={yr}>
                CY {yr}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Holidays by Site"
            value={siteFilter}
            onChange={(e) => setSiteFilter(e.target.value)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold outline-none ${inp}`}
          >
            <option value="ALL">All Sites</option>
            {siteOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={visibleHolidays.length === 0}
            onClick={() =>
              downloadFile(
                `Holidays_${client.clientCode ?? client.id}_CY${selectedCy}.csv`,
                buildHolidayCsv(visibleHolidays),
                'text/csv'
              )
            }
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" /> Export CY {selectedCy}
          </button>

          {!readOnly && (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Holiday CSV
            </button>
          )}
        </div>
      </div>

      {visibleHolidays.length === 0 ? (
        <div
          className={`rounded-xl border border-dashed p-6 text-center text-xs ${bdr} ${muted}`}
        >
          No holidays published for <strong>CY {selectedCy}</strong>
          {siteFilter !== 'ALL' ? ` (${siteFilter})` : ''}.
          {!readOnly && (
            <>
              {' '}Click <strong>Upload Holiday CSV</strong> to add your calendar.
            </>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-inherit">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-3 py-2.5">Holiday Name</th>
                <th className="px-3 py-2.5">Site / Location</th>
                <th className="px-3 py-2.5">Type</th>
                {!readOnly && <th className="px-4 py-2.5 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {visibleHolidays.map((h) => (
                <tr key={h.id} className="hover:bg-indigo-500/5">
                  <td className="px-4 py-2.5 font-mono font-bold">{h.date}</td>
                  <td className="px-3 py-2.5 font-semibold">{h.name}</td>
                  <td className={`px-3 py-2.5 ${muted}`}>{h.site}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        h.type === 'Mandatory'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {h.type}
                    </span>
                  </td>
                  {!readOnly && (
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          deleteHoliday(client.id, h.id);
                          toast('Holiday Removed', `${h.name} (${h.date}) deleted.`);
                        }}
                        className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                        title="Delete holiday"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!readOnly && uploadOpen && (
        <Modal
          title={`Upload Holiday Calendar (.csv) — ${client.name}`}
          subtitle="Columns: Date (YYYY-MM-DD), HolidayName, Site (optional), Type (Mandatory/Optional)"
          onClose={() => setUploadOpen(false)}
          dark={dark}
          maxW="max-w-lg"
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-400" /> Choose .csv File
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile('Sample_Holiday_Calendar.csv', SAMPLE_CSV, 'text/csv')
                  }
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" /> Sample CSV
                </button>
              </div>

              <select
                value={uploadMode}
                onChange={(e) => setUploadMode(e.target.value as 'merge' | 'replace')}
                className={`rounded-xl border px-2.5 py-1.5 font-semibold ${inp}`}
              >
                <option value="merge">Merge with existing</option>
                <option value="replace">Replace entire list</option>
              </select>
            </div>

            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className={`w-full rounded-xl border p-3 font-mono text-[11px] outline-none ${inp}`}
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveCsv}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2 font-bold text-white cursor-pointer"
              >
                Save Holiday Calendar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
