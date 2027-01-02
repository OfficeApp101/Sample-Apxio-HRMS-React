import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Download,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { Associate, AssociateLeaveRecord, FormXxYearOverride, IndianState } from '../../types/hrms.types';
import { STATES, getDynamicYearRange, parseCycle } from '../../config/statutory.config';
import {
  WEEKDAY_NAMES,
  buildFormXxCsv,
  buildFormXxPrintHtml,
  computeOshLeaveWithWages,
  type HolidayKind,
} from '../../engine/attendanceAndLeave.engine';
import {
  countRefusedLeaveDaysForAssociate,
  useDailyAttendance,
  useHolidayConfig,
} from '../../services/attendance.store';
import { storageRepo } from '../../services/storageRepository';
import { downloadFile, inr } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { NumberInput } from '../../components/ui/NumberInput';
type ManualOshInputs = FormXxYearOverride;
const FORM_XX_STORAGE_KEY = 'apxio_form_xx_overrides_v1';
const loadPersistedFormXxOverrides = (): Record<string, Record<string, ManualOshInputs>> => {
  try {
    const raw = storageRepo.getItem(FORM_XX_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Record<string, ManualOshInputs>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};
export const LeaveWithWagesPanel: React.FC<{
  dark: boolean;
  clientFilter?: string;
  membersOverride?: Associate[];
  leavesMapOverride?: Record<string, AssociateLeaveRecord>;
}> = ({ dark, clientFilter = 'ALL', membersOverride, leavesMapOverride }) => {
  const {
    activeCycle,
    associates: wsAssociates,
    leavesMap: wsLeavesMap,
    getClientBillingOffice,
    toast,
  } = useWorkspace();
  const associates = membersOverride ?? wsAssociates;
  const leavesMap = leavesMapOverride ?? wsLeavesMap;
  const {
    holidayConfig,
    updateHolidayConfig,
    addHoliday,
    removeHoliday,
    resetDefaultHolidays,
  } = useHolidayConfig();
  const { attendanceMap } = useDailyAttendance();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [calYear, setCalYear] = useState<number>(() => parseCycle(activeCycle).year || 2026);
  const [subTab, setSubTab] = useState<'formxx' | 'holidays'>('formxx');
  const [overridesByYear, setOverridesByYear] = useState<
    Record<string, Record<string, ManualOshInputs>>
  >(loadPersistedFormXxOverrides);
  const yearKey = String(calYear);
  const overrides = overridesByYear[yearKey] ?? {};
  const [confirmDelHolId, setConfirmDelHolId] = useState<string | null>(null);
  const [newHol, setNewHol] = useState<{
    date: string;
    name: string;
    kind: HolidayKind;
    stateScope: 'ALL' | IndianState;
  }>({
    date: `${calYear}-05-01`,
    name: '',
    kind: 'State',
    stateScope: 'Maharashtra',
  });
  const eligiblePoolCount = useMemo(
    () =>
      associates.filter(
        (a) =>
          a.status !== 'Pre-Joining' &&
          (clientFilter === 'ALL' || a.clientId === clientFilter)
      ).length,
    [associates, clientFilter]
  );
  // Strict Opt-In Guardrail: ONLY individuals explicitly checked for LWW during onboarding appear here
  const scopedAssociates = useMemo(
    () =>
      associates.filter(
        (a) =>
          a.status !== 'Pre-Joining' &&
          Boolean(a.lwwApplicable) &&
          (clientFilter === 'ALL' || a.clientId === clientFilter)
      ),
    [associates, clientFilter]
  );
  const excludedNonLwwCount = Math.max(0, eligiblePoolCount - scopedAssociates.length);
  const rows = useMemo(() => {
    return scopedAssociates.map((a) => {
      const ov = overrides[a.id] ?? {};
      const autoRefused = countRefusedLeaveDaysForAssociate(a.id, calYear);
      const lvUsed = leavesMap[a.id]?.elUsed ?? 0;
      let recordedDaysWorked = 0;
      const yearPrefix = `${calYear}-`;
      Object.values(attendanceMap).forEach((byAsc) => {
        const grid = byAsc?.[a.id];
        if (!grid) return;
        Object.entries(grid).forEach(([dateIso, entry]) => {
          if (!dateIso.startsWith(yearPrefix) || !entry) return;
          if (entry.status === 'P') recordedDaysWorked += 1;
          else if (entry.status === 'HD') recordedDaysWorked += 0.5;
        });
      });
      const heuristicDaysWorked =
        a.joiningDate && a.joiningDate > `${calYear}-01-01`
          ? Math.max(
              0,
              Math.min(
                280,
                Math.round(
                  (new Date(`${calYear}-12-31T00:00:00`).getTime() -
                    new Date(`${a.joiningDate}T00:00:00`).getTime()) /
                    86_400_000
                ) * 0.8
              )
            )
          : 260;
      const defaultDaysWorked =
        recordedDaysWorked > 0 ? Math.round(recordedDaysWorked) : heuristicDaysWorked;
      const input = {
        associateId: a.id,
        empCode: a.empCode,
        fullName: a.fullName,
        clientName: a.clientName,
        role: a.role,
        joiningDate: a.joiningDate,
        calendarYear: calYear,
        basicPlusDaMonthly: a.salaryStructure.basic || Math.round(a.monthlyGross * 0.51),
        daysActuallyWorked: ov.daysWorked ?? defaultDaysWorked,
        eligibilityOnlyDays: ov.eligibilityOnlyDays ?? 0,
        previousYearNormalBalance: ov.openingNormal ?? 0,
        refusedLeaveDays: ov.refusedDays ?? autoRefused,
        availedInYear: ov.availedInYear ?? lvUsed,
        isAdolescent: Boolean(ov.isAdolescent),
      };
      return { asc: a, input, result: computeOshLeaveWithWages(input) };
    });
  }, [scopedAssociates, overrides, leavesMap, attendanceMap, calYear]);
  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          eligible: acc.eligible + (r.result.isEligible ? 1 : 0),
          earned: acc.earned + r.result.earnedCurrentYear,
          refusedCf: acc.refusedCf + r.result.refusedCarryForward,
          encashDays: acc.encashDays + r.result.excessEncashableDays,
          encashInr: acc.encashInr + r.result.yearEndEncashmentInr,
        }),
        { eligible: 0, earned: 0, refusedCf: 0, encashDays: 0, encashInr: 0 }
      ),
    [rows]
  );
  const setField = (ascId: string, patch: Partial<ManualOshInputs>): void => {
    setOverridesByYear((prev) => {
      const yearMap = prev[yearKey] ?? {};
      const next: Record<string, Record<string, ManualOshInputs>> = {
        ...prev,
        [yearKey]: {
          ...yearMap,
          [ascId]: { ...(yearMap[ascId] ?? {}), ...patch },
        },
      };
      try {
        storageRepo.setItem(FORM_XX_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  };
  const activeAgency = getClientBillingOffice(clientFilter !== 'ALL' ? clientFilter : undefined);
  return (
    <div className="space-y-4 text-xs">
      {/* Sub-Switch + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`inline-flex rounded-xl border p-1 gap-1 ${bdr}`}>
          <button
            type="button"
            onClick={() => setSubTab('formxx')}
            className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
              subTab === 'formxx' ? 'bg-indigo-600 text-white' : muted
            }`}
          >
            OSH Sec 32 / Form XX ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('holidays')}
            className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
              subTab === 'holidays' ? 'bg-indigo-600 text-white' : muted
            }`}
          >
            Holidays, Weekly Off &amp; Shifts ({holidayConfig.holidays.length})
          </button>
        </div>
        {subTab === 'formxx' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={calYear}
              onChange={(e) => setCalYear(Number(e.target.value))}
              className={`rounded-xl border px-3 py-1.5 font-mono font-bold ${inp}`}
            >
              {getDynamicYearRange(calYear).map((y) => (
                <option key={y} value={y}>
                  CY {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const res = buildFormXxCsv(
                  rows.map((r) => r.result),
                  activeAgency,
                  calYear
                );
                downloadFile(res.filename, res.content, 'text/csv');
                toast('Form XX Exported', `Downloaded ${res.filename} (retain 5 yrs per Central Rules).`);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Form XX (.csv)
            </button>
            <button
              type="button"
              onClick={() => {
                const html = buildFormXxPrintHtml(
                  rows.map((r) => r.result),
                  activeAgency,
                  calYear
                );
                const win = window.open('', '_blank', 'width=1160,height=760');
                if (!win) return;
                win.document.write(html);
                win.document.close();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 font-bold text-white shadow cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Official PDF
            </button>
          </div>
        )}
      </div>
      {subTab === 'formxx' ? (
        <>
          <div className={`rounded-xl border px-3.5 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
            <span className="font-bold text-indigo-400">
              Opt-In LWW Filter Active — Showing {rows.length} checked individual{rows.length === 1 ? '' : 's'}
            </span>
            <span className={muted}>
              {excludedNonLwwCount} staff excluded (LWW not enabled at onboarding) • OSH&amp;WC Form XX Format
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
            <div className={`rounded-xl border p-3 ${card}`}>
              <span className={`block font-sans text-[10px] ${muted}`}>Eligible (180d / ¼ Pro-Rata)</span>
              <strong className="text-base text-emerald-400">{totals.eligible} / {rows.length}</strong>
            </div>
            <div className={`rounded-xl border p-3 ${card}`}>
              <span className={`block font-sans text-[10px] ${muted}`}>Earned CY {calYear} (1/20d)</span>
              <strong className="text-base text-indigo-400">{totals.earned} Days</strong>
            </div>
            <div className={`rounded-xl border p-3 ${card}`}>
              <span className={`block font-sans text-[10px] ${muted}`}>Refused Leave (Unlimited CF)</span>
              <strong className="text-base text-cyan-400">{totals.refusedCf} Days</strong>
            </div>
            <div className={`rounded-xl border p-3 ${card}`}>
              <span className={`block font-sans text-[10px] ${muted}`}>Year-End Encash (&gt;30d)</span>
              <strong className="text-base text-amber-300">
                {totals.encashDays}d • {inr(totals.encashInr)}
              </strong>
            </div>
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-3.5 py-3">Associate &amp; DOJ</th>
                    <th className="px-2 py-3 text-center">Worked / Elig-Only</th>
                    <th className="px-2 py-3 text-center">Req / Status</th>
                    <th className="px-2 py-3 text-center">Open / Availed</th>
                    <th className="px-2 py-3 text-center">Refused (∞ CF)</th>
                    <th className="px-2 py-3 text-right">Earned</th>
                    <th className="px-2 py-3 text-right">Next-Yr CF</th>
                    <th className="px-3.5 py-3 text-right">Excess Encash (Basic÷26)</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-8 text-center font-sans ${muted}`}>
                        No LWW-enrolled individuals in this scope ({excludedNonLwwCount} staff excluded because &ldquo;Leave With Wages (LWW)&rdquo; was not checked during onboarding).
                      </td>
                    </tr>
                  ) : (
                    rows.map(({ asc, input, result }) => (
                      <tr key={asc.id} className="hover:bg-indigo-500/5">
                        <td className="px-3.5 py-2.5 font-sans">
                          <div className="font-bold">
                            {asc.fullName}{' '}
                            <span className={`font-mono font-normal ${muted}`}>({asc.empCode})</span>
                          </div>
                          <div className={`text-[10px] ${muted}`}>
                            DOJ {asc.joiningDate} • Basic {inr(input.basicPlusDaMonthly)} •{' '}
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={input.isAdolescent}
                                onChange={(e) => setField(asc.id, { isAdolescent: e.target.checked })}
                              />
                              1/15d
                            </label>
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <div className="inline-flex gap-1 items-center">
                            <NumberInput
                              min={0}
                              max={366}
                              value={input.daysActuallyWorked}
                              onValueChange={(v) => setField(asc.id, { daysWorked: Math.max(0, v) })}
                              className={`w-14 rounded border px-1.5 py-1 text-center ${inp}`}
                              title="Days actually worked (accrues leave)"
                            />
                            <NumberInput
                              min={0}
                              max={366}
                              value={input.eligibilityOnlyDays}
                              onValueChange={(v) => setField(asc.id, { eligibilityOnlyDays: Math.max(0, v) })}
                              className={`w-12 rounded border px-1.5 py-1 text-center ${inp}`}
                              title="Maternity / lay-off / prior annual leave days (eligibility only)"
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center font-sans">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              result.isEligible
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {result.isEligible
                              ? `✓ ${result.qualifyingDays}/${result.eligibilityThreshold}d`
                              : `${result.daysShortForEligibility}d short`}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <div className="inline-flex gap-1 items-center">
                            <NumberInput
                              min={0}
                              max={90}
                              value={input.previousYearNormalBalance}
                              onValueChange={(v) => setField(asc.id, { openingNormal: Math.max(0, v) })}
                              className={`w-12 rounded border px-1 py-1 text-center ${inp}`}
                              title="Opening normal EL balance (capped at 30)"
                            />
                            <NumberInput
                              min={0}
                              max={90}
                              value={input.availedInYear}
                              onValueChange={(v) => setField(asc.id, { availedInYear: Math.max(0, v) })}
                              className={`w-12 rounded border px-1 py-1 text-center ${inp}`}
                              title="EL availed during calendar year"
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <NumberInput
                            min={0}
                            max={120}
                            value={input.refusedLeaveDays}
                            onValueChange={(v) => setField(asc.id, { refusedDays: Math.max(0, v) })}
                            className={`w-14 rounded border px-1.5 py-1 text-center text-cyan-300 font-bold ${inp}`}
                            title="Advance leave applied & refused (carries forward unlimited)"
                          />
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-indigo-400">
                          +{result.earnedCurrentYear}d
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-emerald-400">
                          {result.totalCarryForwardNextYear}d
                          <span className={`block font-sans text-[9px] font-normal ${muted}`}>
                            {result.normalCarryForwardCapped} + {result.refusedCarryForward} ref.
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          {result.excessEncashableDays > 0 ? (
                            <span className="font-bold text-amber-300">
                              {result.excessEncashableDays}d ({inr(result.yearEndEncashmentInr)})
                            </span>
                          ) : (
                            <span className={muted}>— ({inr(result.dailyWageRate)}/d)</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <div className={`text-[10px] ${muted}`}>
            Note: Indicative OSH Code 2020 Sec 32 register — in-service excess encashment (&gt;30d) is taxable; exit encashment is exempt u/s 10(10AA) up to the ₹25 lakh lifetime cap. Refused advance leave auto-reads from <span className="font-mono">apxio_leave_requests_v1</span> and can be adjusted inline.
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {/* Weekly Off & Shift Allowance Config */}
          <div className={`rounded-2xl border p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 ${card}`}>
            <div>
              <label className="block text-[11px] font-bold mb-1">Primary Weekly Off</label>
              <select
                value={holidayConfig.weeklyOffDay}
                onChange={(e) => updateHolidayConfig({ weeklyOffDay: Number(e.target.value) })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {WEEKDAY_NAMES.map((wd, idx) => (
                  <option key={wd} value={idx}>
                    {wd}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">2nd Weekly Off (Optional)</label>
              <select
                value={holidayConfig.secondWeeklyOffDay ?? ''}
                onChange={(e) =>
                  updateHolidayConfig({
                    secondWeeklyOffDay: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                <option value="">None (6-day week)</option>
                {WEEKDAY_NAMES.map((wd, idx) => (
                  <option key={wd} value={idx}>
                    {wd}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">Night Shift Allowance (₹/day)</label>
              <NumberInput
                min={0}
                value={holidayConfig.nightShiftAllowancePerDay}
                onValueChange={(v) => updateHolidayConfig({ nightShiftAllowancePerDay: Math.max(0, v) })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">Evening Shift Allowance (₹/day)</label>
              <NumberInput
                min={0}
                value={holidayConfig.eveningShiftAllowancePerDay}
                onValueChange={(v) => updateHolidayConfig({ eveningShiftAllowancePerDay: Math.max(0, v) })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
          </div>
          {/* Add Holiday Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newHol.name.trim()) return;
              addHoliday({
                id: `hol-custom-${Date.now()}`,
                date: newHol.date,
                name: newHol.name.trim(),
                kind: newHol.kind,
                states: newHol.stateScope === 'ALL' ? 'ALL' : [newHol.stateScope],
              });
              setNewHol((h) => ({ ...h, name: '' }));
              toast('Holiday Added', 'Daily Attendance calendars will auto-mark this holiday.');
            }}
            className={`rounded-2xl border p-4 flex flex-wrap items-end gap-2.5 ${card}`}
          >
            <div className="min-w-[140px]">
              <label className="block text-[11px] font-bold mb-1">Holiday Date *</label>
              <DatePicker
                value={newHol.date}
                onChange={(iso) => setNewHol({ ...newHol, date: iso })}
                dark={dark}
              />
            </div>
            <div className="flex-1 min-w-[180px]">
              <label className="block text-[11px] font-bold mb-1">Holiday Name *</label>
              <input
                required
                placeholder="e.g. Maharashtra Day / Gudi Padwa"
                value={newHol.name}
                onChange={(e) => setNewHol({ ...newHol, name: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">Type</label>
              <select
                value={newHol.kind}
                onChange={(e) => setNewHol({ ...newHol, kind: e.target.value as HolidayKind })}
                className={`rounded-xl border px-3 py-2 ${inp}`}
              >
                <option value="National">National</option>
                <option value="Festival">Festival</option>
                <option value="State">State</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">Applies To</label>
              <select
                value={newHol.stateScope}
                onChange={(e) =>
                  setNewHol({ ...newHol, stateScope: e.target.value as 'ALL' | IndianState })
                }
                className={`rounded-xl border px-3 py-2 ${inp}`}
              >
                <option value="ALL">All States (Pan-India)</option>
                {STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Holiday
            </button>
            <button
              type="button"
              onClick={() => {
                resetDefaultHolidays();
                toast('Holiday Calendar Reset', 'Restored default 2026–2027 National & Festival list.');
              }}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 font-bold cursor-pointer ${bdr}`}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          </form>
          {/* Holiday List */}
          <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
            <div className="font-extrabold text-cyan-400 flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4" /> Configured Holiday Calendar ({holidayConfig.holidays.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {holidayConfig.holidays.map((h) => (
                <div
                  key={h.id}
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${bdr}`}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">{h.name}</div>
                    <div className={`font-mono text-[10px] ${muted}`}>
                      {h.date} • {h.kind} • {h.states === 'ALL' ? 'Pan-India' : h.states.join(', ')}
                    </div>
                  </div>
                  {confirmDelHolId === h.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        removeHoliday(h.id);
                        setConfirmDelHolId(null);
                      }}
                      onBlur={() => setConfirmDelHolId(null)}
                      className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer shrink-0"
                    >
                      Confirm?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelHolId(h.id)}
                      className="rounded bg-rose-500/15 p-1 text-rose-400 cursor-pointer shrink-0"
                      aria-label="Delete Holiday"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};