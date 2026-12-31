import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Associate, Gender, SkillLevel } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import {
  addMonths,
  defaultStructure,
  downloadFile,
  getInsuranceSummary,
  inr,
  normalizeMobile,
} from '../../engine/formatters';
import { renderAutoFilledLetter } from '../../engine/documents.engine';
import {
  digitsOnly,
  validateBankAccount,
  validateIfsc,
  validatePan,
  validateUan,
} from '../../engine/validators.engine';
import { useLetterWorkflow } from '../../services/letterWorkflow.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { SearchableSelect } from '../../components/ui/SearchableSelect';

interface VendorTakeoverModalProps {
  dark: boolean;
  onClose: () => void;
}

interface ParsedTakeoverRow {
  rowNo: number;
  fullName: string;
  mobile: string;
  pan: string;
  uan: string;
  bankAccount: string;
  ifsc: string;
  role: string;
  continuityDoj: string;
  monthlyGross: number;
  monthlyBillRate: number;
  gender: Gender;
  skillLevel: SkillLevel;
  esicNumber: string | null;
  status: 'valid' | 'warning' | 'blocked';
  notes: string[];
}

const SAMPLE_CSV = [
  'FullName,Mobile,PAN,UAN,BankAccount,IFSC,Role,ContinuityDOJ,MonthlyGross,MonthlyBillRate,Gender,SkillLevel,ESICNumber',
  'Vikram Deshmukh,9820112233,ABCDE1234F,101482910384,50100284719284,HDFC0000240,Field Sales Officer,2023-04-01,28500,36000,Male,Skilled,',
  'Snehal Patil,9820445566,BCDEF5678G,101482910999,50100284719999,ICIC0000104,Branch Coordinator,2022-10-15,24000,30500,Female,Skilled,3100889911',
].join('\n');

export const VendorTakeoverModal: React.FC<VendorTakeoverModalProps> = ({ dark, onClose }) => {
  const {
    activeCycle,
    clients,
    associates,
    setAssociates,
    fnfs,
    letterTemplates,
    minWagesConfig,
    getClientBillingOffice,
    mintAssociateId,
    mintApplicationRef,
    checkDnrMatch,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { issueOrReissueLetter } = useLetterWorkflow();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const activeClients = useMemo(() => clients.filter((c) => c.status !== 'Exited'), [clients]);
  const [clientId, setClientId] = useState<string>(activeClients[0]?.id ?? '');
  const selectedCli = useMemo(
    () => activeClients.find((c) => c.id === clientId) ?? activeClients[0] ?? null,
    [activeClients, clientId]
  );

  const [locationLabel, setLocationLabel] = useState<string>(
    selectedCli?.workLocations[0]?.label ?? ''
  );
  const [poNumber, setPoNumber] = useState<string>(
    selectedCli?.workLocations[0]?.pos[0]?.poNumber ?? ''
  );
  const [previousVendor, setPreviousVendor] = useState<string>('Previous Staffing Vendor');
  const [takeoverDate, setTakeoverDate] = useState<string>(getTodayIso());
  const [autoIssueAppointments, setAutoIssueAppointments] = useState<boolean>(true);
  const [rawCsv, setRawCsv] = useState<string>('');

  const selectedLoc =
    selectedCli?.workLocations.find((l) => l.label === locationLabel) ??
    selectedCli?.workLocations[0];
  const poOptions = selectedLoc?.pos ?? [];

  const parsedRows = useMemo<ParsedTakeoverRow[]>(() => {
    const lines = rawCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    const dataLines = lines[0].toLowerCase().includes('fullname') ? lines.slice(1) : lines;

    return dataLines.map((line, idx) => {
      const sep = line.includes('\t') ? '\t' : ',';
      const cols = line.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
      const [
        fullName = '',
        mobRaw = '',
        panRaw = '',
        uanRaw = '',
        accRaw = '',
        ifscRaw = '',
        role = 'Staffing Associate',
        contDoj = '',
        grossRaw = '25000',
        billRaw = '0',
        genderRaw = 'Male',
        skillRaw = 'Skilled',
        esicRaw = '',
      ] = cols;

      const mobile = normalizeMobile(mobRaw);
      const pan = panRaw.toUpperCase();
      const uan = digitsOnly(uanRaw, 12);
      const bankAccount = digitsOnly(accRaw, 18);
      const ifsc = ifscRaw.toUpperCase();
      const monthlyGross = Math.max(0, Number(grossRaw.replace(/[^0-9.]/g, '')) || 25_000);
      const parsedBill = Math.max(0, Number(billRaw.replace(/[^0-9.]/g, '')) || 0);
      const monthlyBillRate = parsedBill > 0 ? parsedBill : Math.round(monthlyGross * 1.25);

      const notes: string[] = [];
      let blocked = false;

      if (!fullName) {
        blocked = true;
        notes.push('Missing FullName');
      }
      if (mobile.length < 10) {
        blocked = true;
        notes.push('Mobile < 10 digits');
      }
      const dnr = checkDnrMatch(mobile, pan);
      if (dnr) {
        blocked = true;
        notes.push(`DNR Match (${dnr.reason})`);
      }
      const dup = associates.find(
        (a) =>
          (mobile.length === 10 && normalizeMobile(a.mobileNumber || '') === mobile) ||
          (pan.length === 10 && a.panNumber.toUpperCase() === pan) ||
          (uan.length === 12 && digitsOnly(a.uanNumber) === uan)
      );
      if (dup) {
        blocked = true;
        notes.push(`Duplicate of ${dup.fullName} (${dup.empCode || dup.applicationRef})`);
      }

      if (pan && !validatePan(pan, 'individual').valid) notes.push('Invalid PAN format');
      if (!validateUan(uan).valid) notes.push('UAN pending (needed for PF transfer)');
      if (!validateBankAccount(bankAccount).valid) notes.push('Bank A/C incomplete');
      if (!validateIfsc(ifsc).valid) notes.push('IFSC incomplete');

      const status: ParsedTakeoverRow['status'] = blocked
        ? 'blocked'
        : notes.length > 0
        ? 'warning'
        : 'valid';

      return {
        rowNo: idx + 1,
        fullName,
        mobile,
        pan,
        uan,
        bankAccount,
        ifsc,
        role: role || 'Staffing Associate',
        continuityDoj: contDoj || takeoverDate,
        monthlyGross,
        monthlyBillRate,
        gender: genderRaw === 'Female' ? 'Female' : genderRaw === 'Other' ? 'Other' : 'Male',
        skillLevel: (['Unskilled', 'Semi-Skilled', 'Skilled', 'Highly Skilled'].includes(skillRaw)
          ? skillRaw
          : 'Skilled') as SkillLevel,
        esicNumber: esicRaw || null,
        status,
        notes,
      };
    });
  }, [rawCsv, associates, checkDnrMatch, takeoverDate]);

  const committableRows = parsedRows.filter((r) => r.status !== 'blocked');
  const blockedCount = parsedRows.length - committableRows.length;

  const handleFileUpload = (file?: File): void => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setRawCsv(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const commitTakeover = (): void => {
    if (!selectedCli || committableRows.length === 0) {
      toast('Nothing to Import', 'Paste or upload valid transfer rows first.', 'warning');
      return;
    }
    const effState = selectedLoc?.state ?? selectedCli.state;
    const effLoc = selectedLoc?.label ?? 'Main Site';
    const effPo = poNumber || selectedLoc?.pos[0]?.poNumber || '';
    const ins = getInsuranceSummary(selectedCli.insurance);
    const office = getClientBillingOffice(selectedCli.id);

    const createdAssociates: Associate[] = committableRows.map((r, idx) => {
      const empCode = mintAssociateId();
      const appRef = mintApplicationRef();
      return {
        ...SEED_ASSOCIATES[0],
        id: `asc-vt-${Date.now()}-${idx}`,
        empCode,
        applicationRef: appRef,
        fullName: r.fullName,
        mobileNumber: r.mobile,
        gender: r.gender,
        role: r.role,
        skillLevel: r.skillLevel,
        engagementType: 'Transfer',
        transferSource: 'Vendor Takeover',
        previousVendorName: previousVendor.trim() || 'Previous Vendor',
        continuityDoj: r.continuityDoj,
        clientId: selectedCli.id,
        clientName: selectedCli.name,
        location: effLoc,
        poNumber: effPo,
        state: effState,
        status: 'Active',
        joiningDate: takeoverDate,
        contractEndDate: addMonths(takeoverDate, 12),
        monthlyGross: r.monthlyGross,
        monthlyBillRate: r.monthlyBillRate,
        salaryStructure: defaultStructure(r.monthlyGross, effState),
        panNumber: r.pan,
        uanNumber: r.uan,
        esicNumber: r.esicNumber,
        bankAccountNumber: r.bankAccount,
        bankAccountLast4: r.bankAccount.slice(-4),
        ifscCode: r.ifsc,
        insuranceMonthlyCost: ins.total,
        insuranceTags: ins.tags,
        clientManager: selectedCli.contactName,
      };
    });

    setAssociates((prev) => [...createdAssociates, ...prev]);

    if (autoIssueAppointments) {
      createdAssociates.forEach((asc) => {
        const rendered = renderAutoFilledLetter(
          letterTemplates.appointment,
          asc,
          clients,
          fnfs,
          activeCycle,
          minWagesConfig.table,
          office
        );
        issueOrReissueLetter({
          associateId: asc.id,
          empCodeOrRef: asc.empCode,
          associateName: asc.fullName,
          clientId: asc.clientId,
          clientName: asc.clientName,
          letterKey: 'appointment',
          letterTitle: 'Appointment Letter',
          issuedBy: activeUser.fullName,
          issuedText: rendered,
          note: `Auto-issued via Vendor Takeover from ${previousVendor.trim() || 'Previous Vendor'}`,
        });
      });
    }

    logAudit(
      activeUser.fullName,
      `Vendor Takeover ("Lift & Shift") from ${previousVendor.trim() || 'Previous Vendor'} into ${selectedCli.name} (${effLoc}): onboarded ${createdAssociates.length} Transfer associates with Continuity DOJ preserved${autoIssueAppointments ? ' + bulk Appointment Letters issued to ESS' : ''}`
    );
    toast(
      'Vendor Takeover Completed',
      `Onboarded ${createdAssociates.length} Transfer associates into ${selectedCli.name}${autoIssueAppointments ? ' & issued Appointment Letters to ESS' : ''}.`
    );
    onClose();
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <Modal
      title='Mass Vendor Takeover ("Lift & Shift") Wizard'
      subtitle="Transfer existing staff from a rival agency in 1 batch — preserves Continuity DOJ for Gratuity, screens DNR & bulk-issues Appointment Letters"
      onClose={onClose}
      dark={dark}
      maxW="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className={fieldLabelCls}>Destination Client *</label>
            <SearchableSelect
              ariaLabel="Destination Client for Vendor Takeover"
              value={selectedCli?.id ?? ''}
              onChange={(val) => {
                setClientId(val);
                const c = activeClients.find((x) => x.id === val);
                setLocationLabel(c?.workLocations[0]?.label ?? '');
                setPoNumber(c?.workLocations[0]?.pos[0]?.poNumber ?? '');
              }}
              dark={dark}
              searchPlaceholder="Search destination client..."
              options={activeClients.map((c) => ({
                value: c.id,
                label: c.name,
                sublabel: `${c.clientCode ? `${c.clientCode} • ` : ''}${c.state}`,
              }))}
            />
          </div>
          <div>
            <label className={fieldLabelCls}>Work Location</label>
            <select
              value={selectedLoc?.label ?? ''}
              onChange={(e) => {
                const l = selectedCli?.workLocations.find((x) => x.label === e.target.value);
                setLocationLabel(l?.label ?? '');
                setPoNumber(l?.pos[0]?.poNumber ?? '');
              }}
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            >
              {(selectedCli?.workLocations ?? []).map((l) => (
                <option key={l.id} value={l.label}>
                  {l.label} ({l.state})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={fieldLabelCls}>Mapped Client PO</label>
            <select
              value={poNumber}
              onChange={(e) => setPoNumber(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
            >
              {poOptions.length === 0 ? (
                <option value="">No PO Mapped</option>
              ) : (
                poOptions.map((po) => (
                  <option key={po.id} value={po.poNumber}>
                    {po.poNumber}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className={fieldLabelCls}>Outgoing / Previous Vendor Name *</label>
            <input
              value={previousVendor}
              onChange={(e) => setPreviousVendor(e.target.value)}
              placeholder="e.g. TeamLease / Quess / Adecco"
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            />
          </div>
          <div>
            <label className={fieldLabelCls}>Apxio Takeover Date (New DOJ) *</label>
            <DatePicker value={takeoverDate} onChange={setTakeoverDate} dark={dark} />
          </div>
          <div className="flex items-end">
            <label className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer ${bdr}`}>
              <input
                type="checkbox"
                checked={autoIssueAppointments}
                onChange={(e) => setAutoIssueAppointments(e.target.checked)}
              />
              <span className="font-semibold text-indigo-400">
                Bulk-issue Appointment Letters to ESS
              </span>
            </label>
          </div>
        </div>

        {/* Upload / Paste Area */}
        <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-extrabold text-cyan-400 flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5" /> Upload CSV or Paste Excel Rows
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadFile('Apxio_Vendor_Takeover_Template.csv', SAMPLE_CSV, 'text/csv');
                  toast('Template Downloaded', 'Fill ContinuityDOJ to preserve Gratuity tenure.');
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3 h-3 text-emerald-400" /> Sample CSV
              </button>
              <label className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer">
                <Upload className="w-3 h-3" /> Choose CSV File
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>
          <textarea
            rows={4}
            value={rawCsv}
            onChange={(e) => setRawCsv(e.target.value)}
            placeholder="Paste CSV or Excel columns: FullName, Mobile, PAN, UAN, BankAccount, IFSC, Role, ContinuityDOJ (YYYY-MM-DD), MonthlyGross, MonthlyBillRate, Gender, SkillLevel, ESICNumber"
            className={`w-full rounded-xl border p-2.5 font-mono text-[11px] outline-none ${inp}`}
          />
        </div>

        {/* Dry-Run Validation Preview */}
        {parsedRows.length > 0 && (
          <div className={`rounded-xl border overflow-hidden ${bdr}`}>
            <div className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
              <span className="font-bold">
                Dry-Run Validation: <strong className="text-emerald-400">{committableRows.length} Ready</strong>
                {blockedCount > 0 && (
                  <span className="ml-2 text-rose-400">• {blockedCount} Blocked (DNR/Duplicate)</span>
                )}
              </span>
              <span className={`text-[10px] ${muted}`}>
                All imported staff are tagged Transfer / Vendor Takeover (0 Clawback)
              </span>
            </div>
            <div className="max-h-48 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-3 py-1.5">#</th>
                    <th className="px-2 py-1.5">Associate &amp; Role</th>
                    <th className="px-2 py-1.5 font-mono">Continuity DOJ</th>
                    <th className="px-2 py-1.5 text-right font-mono">Gross / Bill</th>
                    <th className="px-3 py-1.5">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40">
                  {parsedRows.map((r) => (
                    <tr key={r.rowNo}>
                      <td className="px-3 py-1.5 font-mono">{r.rowNo}</td>
                      <td className="px-2 py-1.5">
                        <div className="font-bold">{r.fullName || '—'}</div>
                        <div className={`text-[10px] ${muted}`}>{r.role} • {r.mobile}</div>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-cyan-400">{r.continuityDoj}</td>
                      <td className="px-2 py-1.5 text-right font-mono">
                        {inr(r.monthlyGross)} / {inr(r.monthlyBillRate)}
                      </td>
                      <td className="px-3 py-1.5">
                        {r.status === 'valid' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Ready
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              r.status === 'blocked' ? 'text-rose-400' : 'text-amber-400'
                            }`}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {r.notes.join(' • ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={committableRows.length === 0 || !selectedCli}
            onClick={commitTakeover}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 disabled:opacity-40 disabled:cursor-not-allowed px-5 py-2 font-bold text-white shadow cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Commit Lift &amp; Shift ({committableRows.length})
          </button>
        </div>
      </div>
    </Modal>
  );
};
