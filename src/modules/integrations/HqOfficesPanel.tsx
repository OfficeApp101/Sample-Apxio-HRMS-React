import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calendar,
  CalendarDays,
  Download,
  Edit3,
  HeartPulse,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AgencyOffice, AgencyProfile, IndianState } from '../../types/hrms.types';
import { GST_CODE_TO_STATE, STATES, STATE_GST_CODES, getDynamicYearRange, getTodayIso } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { validateGstin, validatePan, validateTan } from '../../engine/validators.engine';
import {
  useInternalStaff,
  type CoreCompanyLeavePolicy,
  type CoreHolidayEntry,
  type CoreMemberInsuranceConfig,
  type CoreMemberLeavePolicy,
} from '../../services/internalStaff.store';
import {
  STATE_LEAVE_POLICY_PRESETS,
  defaultCoreInsuranceConfig,
  defaultCoreLeavePolicy,
  defaultHqLeavePolicy,
  getCoreHolidaysFiltered,
  getStandardIndiaHolidaysForYear,
  resolveHqLeavePolicyForState,
  summarizeCoreInsurance,
} from '../coreTeam/coreTeamHelpers';
import { DatePicker } from '../../components/ui/DatePicker';
import { GstinPanTanFields } from '../../components/shared/GstinPanTanFields';
import { NumberInput } from '../../components/ui/NumberInput';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

interface HqOfficesPanelProps {
  dark: boolean;
}

export const HqOfficesPanel: React.FC<HqOfficesPanelProps> = ({ dark }) => {
  const {
    agencyProfile,
    setAgencyProfile,
    agencyOffices,
    setAgencyOffices,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const {
    staff,
    hqInsurancePolicy,
    hqLeavePolicy,
    hqHolidays,
    updateBundle,
  } = useInternalStaff();

  const [tab, setTab] = useState<'company' | 'offices' | 'policies' | 'holidays'>('company');
  const [insDraft, setInsDraft] = useState<CoreMemberInsuranceConfig>(() =>
    hqInsurancePolicy ? { ...hqInsurancePolicy } : defaultCoreInsuranceConfig()
  );
  const [leavePolicyDraft, setLeavePolicyDraft] = useState<CoreCompanyLeavePolicy>(() =>
    hqLeavePolicy
      ? {
          mode: hqLeavePolicy.mode,
          defaultPolicy: { ...defaultCoreLeavePolicy('Male'), ...hqLeavePolicy.defaultPolicy },
          stateOverrides: { ...hqLeavePolicy.stateOverrides },
        }
      : defaultHqLeavePolicy()
  );
  const [selectedPolicyState, setSelectedPolicyState] = useState<IndianState>(agencyProfile.state || 'Maharashtra');
  const [confirmSyncAll, setConfirmSyncAll] = useState(false);

  const currentCalYear = Number.parseInt(getTodayIso().slice(0, 4), 10) || 2026;
  const [holYear, setHolYear] = useState<number>(currentCalYear);
  const [holOfficeFilter, setHolOfficeFilter] = useState<string>('ALL');
  const [editingHolId, setEditingHolId] = useState<string | null>(null);
  const [confirmDelHolId, setConfirmDelHolId] = useState<string | null>(null);
  const [holDraft, setHolDraft] = useState<{
    dateIso: string;
    name: string;
    type: 'Mandatory' | 'Optional';
    officeScope: string;
  }>({
    dateIso: `${currentCalYear}-01-26`,
    name: '',
    type: 'Mandatory',
    officeScope: 'ALL',
  });
  const [editingOfficeId, setEditingOfficeId] = useState<string | null>(null);
  const [confirmDelOfficeId, setConfirmDelOfficeId] = useState<string | null>(null);
  const [profileDraft, setProfileDraft] = useState<AgencyProfile>(() => ({ ...agencyProfile }));
  const [officeDraft, setOfficeDraft] = useState<Omit<AgencyOffice, 'id' | 'isDefault'>>({
    officeLabel: '',
    legalName: agencyProfile.legalName,
    tradeName: agencyProfile.tradeName,
    cin: agencyProfile.cin,
    gstin: '',
    pan: agencyProfile.pan,
    tanNumber: agencyProfile.tanNumber ?? '',
    state: 'Karnataka',
    stateCode: '29',
    address1: '',
    city: '',
    pincode: '',
    epfEstCode: agencyProfile.epfEstCode,
    esicCode: agencyProfile.esicCode,
    signatoryName: agencyProfile.signatoryName,
    signatoryTitle: agencyProfile.signatoryTitle,
    hrEmail: agencyProfile.hrEmail,
    lutNumber: agencyProfile.lutNumber ?? '',
  });

  useEffect(() => {
    setProfileDraft({ ...agencyProfile });
  }, [agencyProfile]);

  useEffect(() => {
    if (hqInsurancePolicy) setInsDraft({ ...hqInsurancePolicy });
  }, [hqInsurancePolicy]);

  useEffect(() => {
    if (hqLeavePolicy) {
      setLeavePolicyDraft({
        mode: hqLeavePolicy.mode,
        defaultPolicy: { ...defaultCoreLeavePolicy('Male'), ...hqLeavePolicy.defaultPolicy },
        stateOverrides: { ...hqLeavePolicy.stateOverrides },
      });
    }
  }, [hqLeavePolicy]);

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const isPlaceholder = (val?: string): boolean => !val || val.trim().startsWith('[');
  // Save-time GSTIN / PAN / State / TAN checks for HQ Profile
  const hqGstinTrim = profileDraft.gstin.trim().toUpperCase();
  const hqPanTrim = profileDraft.pan.trim().toUpperCase();
  const hqTanTrim = (profileDraft.tanNumber ?? '').trim().toUpperCase();
  const hqGstinCheck = validateGstin(hqGstinTrim, profileDraft.state, isPlaceholder(hqPanTrim) ? '' : hqPanTrim);
  const hqPanCheck = validatePan(hqPanTrim, 'corporate');
  const hqTanCheck = validateTan(hqTanTrim);
  const hqStateMismatch =
    !isPlaceholder(hqGstinTrim) &&
    hqGstinTrim.length >= 2 &&
    Boolean(GST_CODE_TO_STATE[hqGstinTrim.slice(0, 2)]) &&
    STATE_GST_CODES[profileDraft.state] !== hqGstinTrim.slice(0, 2);
  const hqPanMismatch =
    hqGstinCheck.valid &&
    !isPlaceholder(hqPanTrim) &&
    hqPanTrim.length === 10 &&
    Boolean(hqGstinCheck.derivedPan) &&
    hqPanTrim !== hqGstinCheck.derivedPan;

  const saveAgencyProfile = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!profileDraft.legalName.trim()) {
      toast('Missing Company Name', 'Legal Company Name cannot be blank.', 'warning');
      return;
    }
    if (!isPlaceholder(hqGstinTrim)) {
      if (!hqGstinCheck.valid) {
        toast('Invalid HQ GSTIN', hqGstinCheck.error || 'Enter a valid 15-character GSTIN.', 'warning');
        return;
      }
      if (hqStateMismatch) {
        toast(
          'GSTIN / State Mismatch',
          `GSTIN prefix ${hqGstinTrim.slice(0, 2)} belongs to ${GST_CODE_TO_STATE[hqGstinTrim.slice(0, 2)]}, not ${profileDraft.state}.`,
          'warning'
        );
        return;
      }
    }
    if (!isPlaceholder(hqPanTrim) && !hqPanCheck.valid) {
      toast('Invalid Corporate PAN', hqPanCheck.error || 'Enter a valid 10-character PAN.', 'warning');
      return;
    }
    if (hqPanMismatch) {
      toast(
        'PAN / GSTIN Mismatch',
        `Corporate PAN (${hqPanTrim}) must match characters 3–12 of GSTIN (${hqGstinCheck.derivedPan}).`,
        'warning'
      );
      return;
    }
    if (!isPlaceholder(hqTanTrim) && !hqTanCheck.valid) {
      toast('Invalid TAN', hqTanCheck.error || 'TAN must be 4 letters, 5 digits, 1 letter (e.g. MUMS12345A).', 'warning');
      return;
    }

    const nextProfile: AgencyProfile = {
      ...profileDraft,
      gstin: isPlaceholder(hqGstinTrim) ? profileDraft.gstin.trim() : hqGstinTrim,
      pan: isPlaceholder(hqPanTrim) ? profileDraft.pan.trim() : hqPanTrim,
      tanNumber: isPlaceholder(hqTanTrim) ? profileDraft.tanNumber?.trim() : hqTanTrim,
      stateCode: STATE_GST_CODES[profileDraft.state] ?? profileDraft.stateCode ?? '27',
    };
    setAgencyProfile(nextProfile);
    setAgencyOffices((prev) =>
      prev.map((o) =>
        o.isDefault
          ? {
              ...o,
              ...nextProfile,
            }
          : o
      )
    );
    logAudit(activeUser.fullName, `Updated HQ Profile & Registered Office Address (${nextProfile.legalName}, ${nextProfile.state})`);
    toast(
      'HQ Profile & Address Saved',
      `${nextProfile.legalName} updated — synced across all Invoices, Payslips & HR Letters.`
    );
  };

  return (
    <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-inherit pb-3">
        <div>
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-400" />
            Corporate HQ Profile &amp; Branch Office Addresses
          </h2>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Centralized master for Registered HQ Address, Branch Offices, Core Team Insurance & Leave Policies (State-wise / Custom), and Holiday Calendar (synced to Core Team ESS, Attendance & PDFs).
          </p>
        </div>
        <div className={`flex flex-wrap rounded-xl border p-1 gap-1 ${bdr}`}>
          <button
            type="button"
            onClick={() => {
              setProfileDraft({ ...agencyProfile });
              setTab('company');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
              tab === 'company' ? 'bg-indigo-600 text-white shadow' : muted
            }`}
          >
            <Building2 className="w-3.5 h-3.5" /> HQ Profile &amp; Address
          </button>
          <button
            type="button"
            onClick={() => setTab('offices')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
              tab === 'offices' ? 'bg-indigo-600 text-white shadow' : muted
            }`}
          >
            <MapPin className="w-3.5 h-3.5" /> Branch Offices ({agencyOffices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('policies')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
              tab === 'policies' ? 'bg-indigo-600 text-white shadow' : muted
            }`}
          >
            <HeartPulse className="w-3.5 h-3.5" /> Insurance &amp; Leave Policy
          </button>
          <button
            type="button"
            onClick={() => setTab('holidays')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
              tab === 'holidays' ? 'bg-emerald-600 text-white shadow' : muted
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" /> Holiday Calendar ({hqHolidays.length})
          </button>
        </div>
      </div>

      {tab === 'company' && (
        <form onSubmit={saveAgencyProfile} className="space-y-3.5">
          <div className={`rounded-xl border p-3 text-[11px] ${bdr} ${muted}`}>
            Update any pending corporate details here (Registered Office Address, CIN, GSTIN, LUT ARN, EPF/ESIC codes, Signatory, or HR Email). Changes persist automatically and sync to all generated letters, payslips &amp; GST invoices.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={fieldLabelCls}>Legal Entity Name *</label>
              <input
                required
                value={profileDraft.legalName}
                onChange={(e) => setProfileDraft({ ...profileDraft, legalName: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Software / Trade Name</label>
              <input
                value={profileDraft.tradeName}
                onChange={(e) => setProfileDraft({ ...profileDraft, tradeName: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Corporate CIN (Editable when finalized)</label>
              <input
                placeholder="e.g. U74999MH2026PTC123456"
                value={profileDraft.cin}
                onChange={(e) => setProfileDraft({ ...profileDraft, cin: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Official Verification Email</label>
              <input
                type="email"
                placeholder="hr@apxio.in"
                value={profileDraft.hrEmail}
                onChange={(e) => setProfileDraft({ ...profileDraft, hrEmail: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <GstinPanTanFields
              dark={dark}
              variant="hq"
              value={profileDraft}
              onChange={(patch) => setProfileDraft((prev) => ({ ...prev, ...patch }))}
            />
            <div className="sm:col-span-2">
              <label className={fieldLabelCls}>Registered Office Address (Editable when finalized)</label>
              <input
                placeholder="Full Registered Office Address"
                value={profileDraft.address1}
                onChange={(e) => setProfileDraft({ ...profileDraft, address1: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>City &amp; Pincode</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="City"
                  value={profileDraft.city}
                  onChange={(e) => setProfileDraft({ ...profileDraft, city: e.target.value })}
                  className={`rounded-xl border px-3 py-2 ${inp}`}
                />
                <input
                  placeholder="Pincode"
                  value={profileDraft.pincode}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                    })
                  }
                  className={`rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>Authorized Signatory Name</label>
              <input
                value={profileDraft.signatoryName}
                onChange={(e) => setProfileDraft({ ...profileDraft, signatoryName: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Signatory Title</label>
              <input
                value={profileDraft.signatoryTitle}
                onChange={(e) => setProfileDraft({ ...profileDraft, signatoryTitle: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>EPF Est. Code / ESIC Code</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="EPF Code"
                  value={profileDraft.epfEstCode}
                  onChange={(e) => setProfileDraft({ ...profileDraft, epfEstCode: e.target.value })}
                  className={`rounded-xl border px-2.5 py-2 font-mono text-[11px] ${inp}`}
                />
                <input
                  placeholder="ESIC Code"
                  value={profileDraft.esicCode}
                  onChange={(e) => setProfileDraft({ ...profileDraft, esicCode: e.target.value })}
                  className={`rounded-xl border px-2.5 py-2 font-mono text-[11px] ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>GST LUT ARN (For SEZ 0% Billing)</label>
              <input
                placeholder="e.g. AD270426000001A"
                value={profileDraft.lutNumber ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, lutNumber: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>PT Registration No. (PTRC)</label>
              <input
                placeholder="e.g. 27999999999P"
                value={profileDraft.ptRegNumber ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, ptRegNumber: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>LWF Registration No.</label>
              <input
                placeholder="e.g. MLWF-MH-2026-001"
                value={profileDraft.lwfNumber ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, lwfNumber: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>WWF Registration No. (e.g. Kerala)</label>
              <input
                placeholder="Optional WWF Reg. No."
                value={profileDraft.wwfNumber ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, wwfNumber: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Corporate Bank Name &amp; Branch</label>
              <input
                placeholder="e.g. HDFC Bank — Andheri East"
                value={profileDraft.bankName ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, bankName: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Corporate Bank Account No.</label>
              <input
                placeholder="Remittance Account Number"
                value={profileDraft.bankAccountNumber ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Corporate Bank IFSC</label>
              <input
                maxLength={11}
                placeholder="e.g. HDFC0000060"
                value={profileDraft.bankIfsc ?? ''}
                onChange={(e) => setProfileDraft({ ...profileDraft, bankIfsc: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11) })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
            <button
              type="button"
              onClick={() => setProfileDraft({ ...agencyProfile })}
              className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
            >
              Reset
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Save Company Profile
            </button>
          </div>
        </form>
      )}


      {tab === 'offices' && (
        <div className="space-y-4">
          <div className={`rounded-xl border p-3 text-[11px] ${bdr} ${muted}`}>
            Maintain multiple Apxio offices or state GST branches. Map each client in <strong>Client 360°</strong> to a billing office to automatically drive <strong>CGST+SGST vs. IGST</strong>, Invoice/NetPay headers, Form 16 deductor blocks, and Official PDFs.
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto">
            {agencyOffices.map((off) => (
              <div key={off.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${off.isDefault ? 'border-emerald-500/40 bg-emerald-500/5' : bdr}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-extrabold">{off.officeLabel}</span>
                    {off.isDefault && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-bold text-emerald-400">
                        DEFAULT HQ
                      </span>
                    )}
                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-300">
                      {off.state} ({off.stateCode})
                    </span>
                  </div>
                  <div className={`font-mono text-[10px] mt-0.5 ${muted}`}>
                    GSTIN: {off.gstin} • PAN: {off.pan} • TAN: {off.tanNumber || '—'}
                  </div>
                  <div className={`text-[10px] truncate ${muted}`}>
                    {off.address1}, {off.city} - {off.pincode} • {off.hrEmail}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!off.isDefault && (
                    <button
                      type="button"
                      onClick={() => {
                        setAgencyOffices((prev) =>
                          prev.map((x) => ({ ...x, isDefault: x.id === off.id }))
                        );
                        const { id: _id, officeLabel: _lbl, isDefault: _def, ...prof } = off;
                        setAgencyProfile(prof);
                        toast('Default HQ Updated', `${off.officeLabel} is now the default billing office.`);
                      }}
                      className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:bg-emerald-500/10 text-emerald-400`}
                    >
                      Set HQ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const { id: _id, isDefault: _def, ...rest } = off;
                      setEditingOfficeId(off.id);
                      setOfficeDraft({ ...rest, tanNumber: rest.tanNumber ?? '', lutNumber: rest.lutNumber ?? '' });
                    }}
                    className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                    aria-label="Edit Office"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                  </button>
                  {!off.isDefault && agencyOffices.length > 1 && (
                    confirmDelOfficeId === off.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAgencyOffices((prev) => prev.filter((x) => x.id !== off.id));
                          setConfirmDelOfficeId(null);
                          toast('Office Removed', `Deleted ${off.officeLabel}.`, 'warning');
                        }}
                        onBlur={() => setConfirmDelOfficeId(null)}
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        Confirm?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelOfficeId(off.id)}
                        className="rounded-lg bg-rose-500/15 p-1 text-rose-400 cursor-pointer"
                        aria-label="Delete Office"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!officeDraft.officeLabel.trim() || !officeDraft.city.trim()) {
                toast('Missing Office Details', 'Office Label and City are required.', 'warning');
                return;
              }
              const cleanGstin = officeDraft.gstin.trim().toUpperCase();
              const cleanPan = officeDraft.pan.trim().toUpperCase();
              const cleanTan = (officeDraft.tanNumber ?? '').trim().toUpperCase();

              if (cleanGstin) {
                const gCheck = validateGstin(cleanGstin, officeDraft.state, isPlaceholder(cleanPan) ? '' : cleanPan);
                if (!gCheck.valid) {
                  toast('Invalid Branch GSTIN', gCheck.error ?? 'Enter valid 15-char GSTIN.', 'warning');
                  return;
                }
                if (gCheck.stateCode && STATE_GST_CODES[officeDraft.state] !== gCheck.stateCode) {
                  toast(
                    'Branch GSTIN / State Mismatch',
                    `GSTIN starts with ${gCheck.stateCode} (${gCheck.derivedState}), which conflicts with ${officeDraft.state}.`,
                    'warning'
                  );
                  return;
                }
                if (!isPlaceholder(cleanPan) && gCheck.derivedPan && cleanPan !== gCheck.derivedPan) {
                  toast(
                    'Branch GSTIN / PAN Mismatch',
                    `Embedded GSTIN PAN (${gCheck.derivedPan}) conflicts with Branch PAN (${cleanPan}).`,
                    'warning'
                  );
                  return;
                }
              }
              if (!isPlaceholder(cleanPan) && !validatePan(cleanPan, 'corporate').valid) {
                toast('Invalid Branch PAN', validatePan(cleanPan, 'corporate').error ?? 'Enter valid 10-char PAN.', 'warning');
                return;
              }
              if (!isPlaceholder(cleanTan) && !validateTan(cleanTan).valid) {
                toast('Invalid Branch TAN', validateTan(cleanTan).error ?? 'Enter valid 10-char TAN.', 'warning');
                return;
              }
              const stCode = STATE_GST_CODES[officeDraft.state] ?? officeDraft.stateCode;
              if (editingOfficeId) {
                setAgencyOffices((prev) =>
                  prev.map((o) =>
                    o.id === editingOfficeId
                      ? {
                          ...o,
                          ...officeDraft,
                          officeLabel: officeDraft.officeLabel.trim(),
                          gstin: cleanGstin || o.gstin,
                          pan: cleanPan || o.pan,
                          tanNumber: cleanTan || o.tanNumber,
                          stateCode: stCode,
                        }
                      : o
                  )
                );
                if (agencyOffices.find((o) => o.id === editingOfficeId)?.isDefault) {
                  setAgencyProfile((p) => ({
                    ...p,
                    ...officeDraft,
                    gstin: cleanGstin || p.gstin,
                    pan: cleanPan || p.pan,
                    tanNumber: cleanTan || p.tanNumber,
                    stateCode: stCode,
                  }));
                }
                toast('Office Updated', `Saved changes for ${officeDraft.officeLabel}.`);
                setEditingOfficeId(null);
              } else {
                const created: AgencyOffice = {
                  ...officeDraft,
                  id: `off-${Date.now()}`,
                  officeLabel: officeDraft.officeLabel.trim(),
                  gstin: cleanGstin || agencyProfile.gstin,
                  pan: cleanPan || agencyProfile.pan,
                  tanNumber: cleanTan || agencyProfile.tanNumber,
                  stateCode: stCode,
                  isDefault: false,
                };
                setAgencyOffices((prev) => [...prev, created]);
                toast('Branch Office Added', `${created.officeLabel} (${created.state}) ready for client mapping.`);
              }
              setOfficeDraft((d) => ({ ...d, officeLabel: '', gstin: '', address1: '', city: '', pincode: '' }));
            }}
            className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-cyan-400">
                {editingOfficeId ? 'Edit Office / Branch' : 'Add New Office / State GST Branch'}
              </span>
              {editingOfficeId && (
                <button
                  type="button"
                  onClick={() => setEditingOfficeId(null)}
                  className="text-[10px] font-bold text-amber-400 hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] font-bold mb-1">Office Label *</label>
                <input
                  required
                  placeholder="e.g. Bengaluru Branch"
                  value={officeDraft.officeLabel}
                  onChange={(e) => setOfficeDraft({ ...officeDraft, officeLabel: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 ${inp}`}
                />
              </div>
              <GstinPanTanFields
                dark={dark}
                variant="branch"
                value={officeDraft}
                onChange={(patch) => setOfficeDraft((prev) => ({ ...prev, ...patch }))}
              />
              <div>
                <label className="block text-[10px] font-bold mb-1">Signatory Name</label>
                <input
                  placeholder="Authorized Signatory"
                  value={officeDraft.signatoryName}
                  onChange={(e) => setOfficeDraft({ ...officeDraft, signatoryName: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 ${inp}`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold mb-1">Street Address</label>
                <input
                  placeholder="Building, Street, Area"
                  value={officeDraft.address1}
                  onChange={(e) => setOfficeDraft({ ...officeDraft, address1: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 ${inp}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[10px] font-bold mb-1">City *</label>
                  <input
                    required
                    placeholder="City"
                    value={officeDraft.city}
                    onChange={(e) => setOfficeDraft({ ...officeDraft, city: e.target.value })}
                    className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold mb-1">PIN</label>
                  <input
                    placeholder="6 digits"
                    value={officeDraft.pincode}
                    onChange={(e) => setOfficeDraft({ ...officeDraft, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    className={`w-full rounded-xl border px-2 py-1.5 font-mono ${inp}`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">EPF Sub-Code</label>
                <input
                  placeholder="EPF Code"
                  value={officeDraft.epfEstCode}
                  onChange={(e) => setOfficeDraft({ ...officeDraft, epfEstCode: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">ESIC Sub-Code</label>
                <input
                  placeholder="ESIC Code"
                  value={officeDraft.esicCode}
                  onChange={(e) => setOfficeDraft({ ...officeDraft, esicCode: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">GST LUT ARN (SEZ 0%)</label>
                <input
                  placeholder="LUT ARN"
                  value={officeDraft.lutNumber ?? ''}
                  onChange={(e) => setOfficeDraft({ ...officeDraft, lutNumber: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {editingOfficeId ? 'Save Office' : 'Add Branch Office'}
              </button>
            </div>
          </form>
        </div>
      )}


      {/* ====================================================================
          TAB 3: INSURANCE POLICY & LEAVE POLICY (STATE-WISE OR CUSTOM)
         ==================================================================== */}
      {tab === 'policies' && (() => {
        const isStateWise = leavePolicyDraft.mode === 'State S&E Act';
        const statePreset = STATE_LEAVE_POLICY_PRESETS[selectedPolicyState];
        const hasStateOverride = Boolean(leavePolicyDraft.stateOverrides[selectedPolicyState]);
        const activePolicy: CoreMemberLeavePolicy = isStateWise
          ? {
              ...defaultCoreLeavePolicy('Male'),
              ...leavePolicyDraft.defaultPolicy,
              ...(statePreset ?? {}),
              ...(leavePolicyDraft.stateOverrides[selectedPolicyState] ?? {}),
            }
          : {
              ...defaultCoreLeavePolicy('Male'),
              ...leavePolicyDraft.defaultPolicy,
            };

        const patchActivePolicy = (patch: Partial<CoreMemberLeavePolicy>): void => {
          if (isStateWise) {
            setLeavePolicyDraft((prev) => ({
              ...prev,
              stateOverrides: {
                ...prev.stateOverrides,
                [selectedPolicyState]: {
                  ...(prev.stateOverrides[selectedPolicyState] ?? {}),
                  ...patch,
                },
              },
            }));
          } else {
            setLeavePolicyDraft((prev) => ({
              ...prev,
              defaultPolicy: {
                ...prev.defaultPolicy,
                ...patch,
              },
            }));
          }
        };

        const insPreview = summarizeCoreInsurance(insDraft, false);
        const overriddenStates = Object.keys(leavePolicyDraft.stateOverrides) as IndianState[];

        const saveHqPolicies = (): void => {
          updateBundle((prev) => ({
            ...prev,
            hqInsurancePolicy: { ...insDraft },
            hqLeavePolicy: {
              mode: leavePolicyDraft.mode,
              defaultPolicy: { ...leavePolicyDraft.defaultPolicy },
              stateOverrides: { ...leavePolicyDraft.stateOverrides },
            },
          }));
          logAudit(
            activeUser.fullName,
            `Saved HQ Core Team Insurance (${insPreview.tags.join('+') || 'None'}, ${inr(insPreview.total)}/mo) & Leave Policy (${leavePolicyDraft.mode})`
          );
          toast(
            'HQ Policies Saved',
            `Insurance & ${leavePolicyDraft.mode} Leave Policy synced to Core Team.`
          );
        };

        const applyPoliciesToAllCoreStaff = (): void => {
          updateBundle((prev) => {
            const nextLeaveMap = { ...prev.memberLeavePolicies };
            const nextInsMap = { ...prev.memberInsuranceMap };
            for (const member of prev.staff) {
              nextLeaveMap[member.id] = resolveHqLeavePolicyForState(
                leavePolicyDraft,
                member.state,
                member.gender
              );
              nextInsMap[member.id] = { ...insDraft };
            }
            return {
              ...prev,
              hqInsurancePolicy: { ...insDraft },
              hqLeavePolicy: {
                mode: leavePolicyDraft.mode,
                defaultPolicy: { ...leavePolicyDraft.defaultPolicy },
                stateOverrides: { ...leavePolicyDraft.stateOverrides },
              },
              memberLeavePolicies: nextLeaveMap,
              memberInsuranceMap: nextInsMap,
            };
          });
          setConfirmSyncAll(false);
          logAudit(
            activeUser.fullName,
            `Propagated HQ Insurance & ${leavePolicyDraft.mode} Leave Policy to all ${staff.length} Core Team members`
          );
          toast(
            'Synced to All Core Team',
            `Updated Insurance & Leave entitlements across ${staff.length} member profile(s).`
          );
        };

        const smallLabelCls = `block text-[10px] font-bold mb-1 ${muted}`;

        return (
          <div className="space-y-5 text-xs">
            {/* ---- SECTION A: HQ DEFAULT GROUP INSURANCE POLICY ---- */}
            <div className={`rounded-2xl border p-4 space-y-3.5 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-inherit pb-2.5">
                <div>
                  <h3 className="text-sm font-extrabold text-fuchsia-400 flex items-center gap-1.5">
                    <HeartPulse className="w-4 h-4" /> Company Default Insurance Policy (GMC + GPA, EC, GTL)
                  </h3>
                  <p className={`text-[11px] mt-0.5 ${muted}`}>
                    Default employer-funded insurance policy applied automatically to Core Team profiles (EC/WC is auto-excluded for ESIC-covered employees).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-fuchsia-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-fuchsia-300">
                    Active: {insPreview.tags.join(' + ') || 'None'}
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                    {inr(insPreview.total)}/mo ({inr(insPreview.total * 12)}/yr)
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* GMC */}
                <div className={`rounded-xl border p-3 space-y-2 ${insDraft.gmcEnabled ? 'border-fuchsia-500/40 bg-fuchsia-500/5' : bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insDraft.gmcEnabled}
                      onChange={(e) => setInsDraft({ ...insDraft, gmcEnabled: e.target.checked })}
                    />
                    <span>GMC — Group Mediclaim</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className={smallLabelCls}>Sum Insured</label>
                      <select
                        disabled={!insDraft.gmcEnabled}
                        value={insDraft.gmcSumInsured}
                        onChange={(e) => setInsDraft({ ...insDraft, gmcSumInsured: e.target.value })}
                        className={`w-full rounded-lg border px-2 py-1.5 text-[11px] disabled:opacity-40 ${inp}`}
                      >
                        <option value="₹2L">₹2L</option>
                        <option value="₹3L">₹3L</option>
                        <option value="₹5L">₹5L</option>
                        <option value="₹10L">₹10L</option>
                      </select>
                    </div>
                    <div>
                      <label className={smallLabelCls}>Coverage</label>
                      <select
                        disabled={!insDraft.gmcEnabled}
                        value={insDraft.gmcCoverageType}
                        onChange={(e) =>
                          setInsDraft({
                            ...insDraft,
                            gmcCoverageType: e.target.value as 'Self Only' | 'Family Floater',
                          })
                        }
                        className={`w-full rounded-lg border px-2 py-1.5 text-[11px] disabled:opacity-40 ${inp}`}
                      >
                        <option value="Self Only">Self Only</option>
                        <option value="Family Floater">Family Floater</option>
                      </select>
                    </div>
                    <div>
                      <label className={smallLabelCls}>Premium (₹/mo)</label>
                      <NumberInput
                        disabled={!insDraft.gmcEnabled}
                        value={insDraft.gmcPremium}
                        onValueChange={(v) => setInsDraft({ ...insDraft, gmcPremium: Math.max(0, v || 0) })}
                        min={0}
                        allowDecimal={false}
                        className={`w-full rounded-lg border px-2 py-1.5 font-mono text-[11px] disabled:opacity-40 ${inp}`}
                      />
                    </div>
                  </div>
                </div>

                {/* GPA */}
                <div className={`rounded-xl border p-3 space-y-2 ${insDraft.gpaEnabled ? 'border-indigo-500/40 bg-indigo-500/5' : bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insDraft.gpaEnabled}
                      onChange={(e) => setInsDraft({ ...insDraft, gpaEnabled: e.target.checked })}
                    />
                    <span>GPA — Group Personal Accident</span>
                  </label>
                  <div>
                    <label className={smallLabelCls}>Employer Premium (₹/mo)</label>
                    <NumberInput
                      disabled={!insDraft.gpaEnabled}
                      value={insDraft.gpaPremium}
                      onValueChange={(v) => setInsDraft({ ...insDraft, gpaPremium: Math.max(0, v || 0) })}
                      min={0}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>
                </div>

                {/* EC */}
                <div className={`rounded-xl border p-3 space-y-2 ${insDraft.ecEnabled ? 'border-cyan-500/40 bg-cyan-500/5' : bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insDraft.ecEnabled}
                      onChange={(e) => setInsDraft({ ...insDraft, ecEnabled: e.target.checked })}
                    />
                    <span>EC — Employees&apos; Compensation (Non-ESIC Staff)</span>
                  </label>
                  <div>
                    <label className={smallLabelCls}>Employer Premium (₹/mo)</label>
                    <NumberInput
                      disabled={!insDraft.ecEnabled}
                      value={insDraft.ecPremium}
                      onValueChange={(v) => setInsDraft({ ...insDraft, ecPremium: Math.max(0, v || 0) })}
                      min={0}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>
                </div>

                {/* GTL */}
                <div className={`rounded-xl border p-3 space-y-2 ${insDraft.gtlEnabled ? 'border-emerald-500/40 bg-emerald-500/5' : bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insDraft.gtlEnabled}
                      onChange={(e) => setInsDraft({ ...insDraft, gtlEnabled: e.target.checked })}
                    />
                    <span>GTL — Group Term Life</span>
                  </label>
                  <div>
                    <label className={smallLabelCls}>Employer Premium (₹/mo)</label>
                    <NumberInput
                      disabled={!insDraft.gtlEnabled}
                      value={insDraft.gtlPremium}
                      onValueChange={(v) => setInsDraft({ ...insDraft, gtlPremium: Math.max(0, v || 0) })}
                      min={0}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* ---- SECTION B: LEAVE POLICY (STATE-WISE OR CUSTOM) ---- */}
            <div className={`rounded-2xl border p-4 space-y-4 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-inherit pb-2.5">
                <div>
                  <h3 className="text-sm font-extrabold text-cyan-400 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4" /> Company Leave Policy — State-Wise or Custom
                  </h3>
                  <p className={`text-[11px] mt-0.5 ${muted}`}>
                    Configure annual quotas, Optional Leave balance, Paternity &amp; Maternity leave, Maximum LE (encashment) days, Maximum Carry-Forward days, and Monthly Capping per leave type.
                  </p>
                </div>

                <div className={`inline-flex rounded-xl border p-1 ${bdr}`}>
                  <button
                    type="button"
                    onClick={() => setLeavePolicyDraft((p) => ({ ...p, mode: 'State S&E Act' }))}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                      isStateWise ? 'bg-indigo-600 text-white shadow' : muted
                    }`}
                  >
                    State-Wise (S&amp;E Act)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeavePolicyDraft((p) => ({ ...p, mode: 'Custom Company Policy' }))}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                      !isStateWise ? 'bg-indigo-600 text-white shadow' : muted
                    }`}
                  >
                    Custom Company Policy
                  </button>
                </div>
              </div>

              {/* State selector when in State-Wise mode */}
              {isStateWise && (
                <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${bdr} ${dark ? 'bg-slate-950/40' : 'bg-slate-50'}`}>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="text-[11px] font-extrabold text-cyan-400">Configure State Policy:</label>
                    <select
                      value={selectedPolicyState}
                      onChange={(e) => setSelectedPolicyState(e.target.value as IndianState)}
                      className={`rounded-xl border px-3 py-1.5 font-bold ${inp}`}
                    >
                      {STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                          {leavePolicyDraft.stateOverrides[st] ? ' (Customised)' : STATE_LEAVE_POLICY_PRESETS[st] ? ' (Preset)' : ''}
                        </option>
                      ))}
                    </select>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        hasStateOverride
                          ? 'bg-indigo-500/20 text-indigo-300'
                          : statePreset
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-slate-500/20 text-slate-300'
                      }`}
                    >
                      {hasStateOverride
                        ? 'Custom State Override'
                        : statePreset
                        ? 'Indicative S&E Preset (Editable)'
                        : 'Company Default Baseline'}
                    </span>
                  </div>
                  {hasStateOverride && (
                    <button
                      type="button"
                      onClick={() =>
                        setLeavePolicyDraft((prev) => {
                          const next = { ...prev.stateOverrides };
                          delete next[selectedPolicyState];
                          return { ...prev, stateOverrides: next };
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                    >
                      <RotateCcw className="w-3 h-3" /> Reset {selectedPolicyState}
                    </button>
                  )}
                </div>
              )}

              {/* 1. Annual Quotas, Optional Leave, Maternity & Paternity */}
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 mb-2">
                  1. Annual Leave Entitlements &amp; Statutory Leaves {isStateWise ? `(${selectedPolicyState})` : '(All Offices)'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePolicy.clApplicable}
                        onChange={(e) => patchActivePolicy({ clApplicable: e.target.checked })}
                      />
                      <span>Casual Leave (CL / yr)</span>
                    </label>
                    <NumberInput
                      disabled={!activePolicy.clApplicable}
                      value={activePolicy.casualLeaves}
                      onValueChange={(v) => patchActivePolicy({ casualLeaves: Math.max(0, v || 0) })}
                      min={0}
                      max={30}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePolicy.slApplicable}
                        onChange={(e) => patchActivePolicy({ slApplicable: e.target.checked })}
                      />
                      <span>Sick Leave (SL / yr)</span>
                    </label>
                    <NumberInput
                      disabled={!activePolicy.slApplicable}
                      value={activePolicy.sickLeaves}
                      onValueChange={(v) => patchActivePolicy({ sickLeaves: Math.max(0, v || 0) })}
                      min={0}
                      max={30}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePolicy.elApplicable}
                        onChange={(e) => patchActivePolicy({ elApplicable: e.target.checked })}
                      />
                      <span>Earned Leave (EL / yr)</span>
                    </label>
                    <NumberInput
                      disabled={!activePolicy.elApplicable}
                      value={activePolicy.earnedLeaves}
                      onValueChange={(v) => patchActivePolicy({ earnedLeaves: Math.max(0, v || 0) })}
                      min={0}
                      max={60}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 ${activePolicy.optApplicable !== false ? 'border-amber-500/40 bg-amber-500/5' : bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer text-amber-300">
                      <input
                        type="checkbox"
                        checked={activePolicy.optApplicable !== false}
                        onChange={(e) => patchActivePolicy({ optApplicable: e.target.checked })}
                      />
                      <span>Optional Leaves (OPT / yr)</span>
                    </label>
                    <NumberInput
                      disabled={activePolicy.optApplicable === false}
                      value={activePolicy.optionalLeaves ?? 2}
                      onValueChange={(v) => patchActivePolicy({ optionalLeaves: Math.max(0, v || 0) })}
                      min={0}
                      max={15}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer text-fuchsia-300">
                      <input
                        type="checkbox"
                        checked={activePolicy.mlApplicable}
                        onChange={(e) => patchActivePolicy({ mlApplicable: e.target.checked })}
                      />
                      <span>Maternity Leave (Weeks)</span>
                    </label>
                    <NumberInput
                      disabled={!activePolicy.mlApplicable}
                      value={activePolicy.maternityWeeks}
                      onValueChange={(v) => patchActivePolicy({ maternityWeeks: Math.max(0, v || 0) })}
                      min={0}
                      max={52}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer text-cyan-300">
                      <input
                        type="checkbox"
                        checked={activePolicy.ptlApplicable}
                        onChange={(e) => patchActivePolicy({ ptlApplicable: e.target.checked })}
                      />
                      <span>Paternity Leave (Days)</span>
                    </label>
                    <NumberInput
                      disabled={!activePolicy.ptlApplicable}
                      value={activePolicy.paternityLeaves}
                      onValueChange={(v) => patchActivePolicy({ paternityLeaves: Math.max(0, v || 0) })}
                      min={0}
                      max={60}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePolicy.oplApplicable !== false}
                        onChange={(e) => patchActivePolicy({ oplApplicable: e.target.checked })}
                      />
                      <span>Other Paid Leave (OPL / yr)</span>
                    </label>
                    <NumberInput
                      disabled={activePolicy.oplApplicable === false}
                      value={activePolicy.otherPaidLeaves ?? 0}
                      onValueChange={(v) => patchActivePolicy({ otherPaidLeaves: Math.max(0, v || 0) })}
                      min={0}
                      max={30}
                      allowDecimal={false}
                      className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                    />
                  </div>

                  <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePolicy.coApplicable}
                        onChange={(e) => patchActivePolicy({ coApplicable: e.target.checked })}
                      />
                      <span>Comp-Off (CO) Enabled</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activePolicy.sandwichRuleEnabled}
                        onChange={(e) => patchActivePolicy({ sandwichRuleEnabled: e.target.checked })}
                      />
                      <span>Apply Sandwich Rule</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* 2. Maximum Carry-Forward & Maximum Leave Encashment (LE) Days */}
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400 mb-2">
                  2. Maximum Carry-Forward &amp; Leave Encashment (LE) Caps
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className={smallLabelCls}>Max Carry-Forward Days (EL)</label>
                    <NumberInput
                      value={activePolicy.maxCarryForwardEl}
                      onValueChange={(v) => patchActivePolicy({ maxCarryForwardEl: Math.max(0, v || 0) })}
                      min={0}
                      max={180}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>Max LE (Encashment) Days</label>
                    <NumberInput
                      value={activePolicy.maxEncashmentDays}
                      onValueChange={(v) => patchActivePolicy({ maxEncashmentDays: Math.max(0, v || 0) })}
                      min={0}
                      max={180}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>LE Payout Schedule</label>
                    <select
                      value={activePolicy.encashmentMode ?? 'EXIT_ONLY'}
                      onChange={(e) =>
                        patchActivePolicy({
                          encashmentMode: e.target.value as 'EXIT_ONLY' | 'JANUARY_PAYROLL',
                        })
                      }
                      className={`w-full rounded-xl border px-3 py-1.5 ${inp}`}
                    >
                      <option value="EXIT_ONLY">At Exit (F&amp;F Settlement)</option>
                      <option value="JANUARY_PAYROLL">Annual January Payroll</option>
                    </select>
                  </div>
                  <div>
                    <label className={smallLabelCls}>SL Medical Cert After (Days)</label>
                    <NumberInput
                      value={activePolicy.slMedicalCertAfterDays ?? 3}
                      onValueChange={(v) => patchActivePolicy({ slMedicalCertAfterDays: Math.max(0, v || 0) })}
                      min={0}
                      max={15}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                </div>
              </div>

              {/* 3. Monthly Capping of Each Leave Type */}
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-400 mb-2">
                  3. Monthly Capping Per Leave Type (0 = No Monthly Limit)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                  <div>
                    <label className={smallLabelCls}>CL / Month</label>
                    <NumberInput
                      value={activePolicy.maxClPerMonth ?? 0}
                      onValueChange={(v) => patchActivePolicy({ maxClPerMonth: Math.max(0, v || 0) })}
                      min={0}
                      max={31}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>SL / Month</label>
                    <NumberInput
                      value={activePolicy.maxSlPerMonth ?? 0}
                      onValueChange={(v) => patchActivePolicy({ maxSlPerMonth: Math.max(0, v || 0) })}
                      min={0}
                      max={31}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>EL / Month</label>
                    <NumberInput
                      value={activePolicy.maxElPerMonth ?? 0}
                      onValueChange={(v) => patchActivePolicy({ maxElPerMonth: Math.max(0, v || 0) })}
                      min={0}
                      max={31}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>OPT / Month</label>
                    <NumberInput
                      value={activePolicy.maxOptPerMonth ?? 0}
                      onValueChange={(v) => patchActivePolicy({ maxOptPerMonth: Math.max(0, v || 0) })}
                      min={0}
                      max={31}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>CO / Month</label>
                    <NumberInput
                      value={activePolicy.maxCoPerMonth ?? 0}
                      onValueChange={(v) => patchActivePolicy({ maxCoPerMonth: Math.max(0, v || 0) })}
                      min={0}
                      max={31}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>OPL / Month</label>
                    <NumberInput
                      value={activePolicy.maxOplPerMonth ?? 0}
                      onValueChange={(v) => patchActivePolicy({ maxOplPerMonth: Math.max(0, v || 0) })}
                      min={0}
                      max={31}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>Max Consec. CL</label>
                    <NumberInput
                      value={activePolicy.maxConsecutiveCl ?? 3}
                      onValueChange={(v) => patchActivePolicy({ maxConsecutiveCl: Math.max(0, v || 0) })}
                      min={0}
                      max={30}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={smallLabelCls}>EL Notice Days</label>
                    <NumberInput
                      value={activePolicy.minNoticeDaysEl ?? 7}
                      onValueChange={(v) => patchActivePolicy({ minNoticeDaysEl: Math.max(0, v || 0) })}
                      min={0}
                      max={60}
                      allowDecimal={false}
                      className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                </div>
              </div>

              {isStateWise && overriddenStates.length > 0 && (
                <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                  <div className="text-[10px] font-extrabold uppercase text-indigo-400">
                    Active Custom State Overrides ({overriddenStates.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {overriddenStates.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setSelectedPolicyState(st)}
                        className="rounded-full bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-0.5 text-[10px] font-bold text-indigo-300 cursor-pointer"
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-inherit">
                <span className={`text-[11px] flex items-center gap-1.5 ${muted}`}>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Synced live to Core Team Onboarding, Attendance, Payroll CTC &amp; Core Team ESS
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {staff.length > 0 && (
                    confirmSyncAll ? (
                      <button
                        type="button"
                        onClick={applyPoliciesToAllCoreStaff}
                        onBlur={() => setConfirmSyncAll(false)}
                        className="rounded-xl bg-amber-600 hover:bg-amber-500 px-3.5 py-2 font-bold text-white cursor-pointer"
                      >
                        Confirm Sync to All {staff.length} Staff?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmSyncAll(true)}
                        className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr} hover:border-amber-500/50 text-amber-300`}
                      >
                        Apply to All {staff.length} Core Staff
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={saveHqPolicies}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Insurance &amp; Leave Policy
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          TAB 4: COMPANY HOLIDAY CALENDAR (SYNCED TO CORE TEAM PORTAL & ESS)
         ==================================================================== */}
      {tab === 'holidays' && (() => {
        const yearHolidays = getCoreHolidaysFiltered(hqHolidays, holYear, holOfficeFilter);
        const mandatoryCount = yearHolidays.filter((h) => h.type === 'Mandatory').length;
        const optionalCount = yearHolidays.filter((h) => h.type === 'Optional').length;

        const saveHoliday = (e: React.FormEvent): void => {
          e.preventDefault();
          if (!holDraft.dateIso || !holDraft.name.trim()) {
            toast('Missing Holiday Details', 'Enter both date and holiday name.', 'warning');
            return;
          }
          const matchedOff = agencyOffices.find((o) => o.officeLabel === holDraft.officeScope);
          if (editingHolId) {
            updateBundle((prev) => ({
              ...prev,
              hqHolidays: prev.hqHolidays.map((h) =>
                h.id === editingHolId
                  ? {
                      ...h,
                      dateIso: holDraft.dateIso,
                      name: holDraft.name.trim(),
                      type: holDraft.type,
                      officeScope: holDraft.officeScope,
                      state: matchedOff?.state,
                    }
                  : h
              ),
            }));
            setEditingHolId(null);
            toast('Holiday Updated', `${holDraft.name.trim()} (${holDraft.dateIso}) saved.`);
          } else {
            const entry: CoreHolidayEntry = {
              id: `hol-${Date.now()}`,
              dateIso: holDraft.dateIso,
              name: holDraft.name.trim(),
              type: holDraft.type,
              officeScope: holDraft.officeScope,
              state: matchedOff?.state,
            };
            updateBundle((prev) => ({
              ...prev,
              hqHolidays: [...prev.hqHolidays, entry],
            }));
            logAudit(activeUser.fullName, `Added HQ Holiday: ${entry.name} (${entry.dateIso}, ${entry.type}, ${entry.officeScope})`);
            toast('Holiday Published', `${entry.name} is now live in Core Team ESS.`);
          }
          setHolDraft((p) => ({ ...p, name: '' }));
        };

        const loadStandardYearHolidays = (): void => {
          const presets = getStandardIndiaHolidaysForYear(holYear);
          updateBundle((prev) => {
            const existingKeys = new Set(
              prev.hqHolidays.map((h) => `${h.dateIso}::${h.officeScope}`)
            );
            const toAdd = presets.filter((p) => !existingKeys.has(`${p.dateIso}::${p.officeScope}`));
            return {
              ...prev,
              hqHolidays: [...prev.hqHolidays, ...toAdd],
            };
          });
          toast(
            `Loaded CY ${holYear} Template`,
            'Standard Indian National & Festival holidays added (edit dates/types per state or branch).'
          );
        };

        const exportHolidaysCsv = (): void => {
          const headers = ['Date', 'Day', 'Holiday Name', 'Type', 'Office Scope', 'State'];
          const rows = yearHolidays.map((h) => {
            const d = new Date(`${h.dateIso}T00:00:00`);
            const dayName = Number.isNaN(d.getTime())
              ? ''
              : d.toLocaleDateString('en-IN', { weekday: 'long' });
            return [h.dateIso, dayName, h.name, h.type, h.officeScope, h.state || 'All'];
          });
          const csv = [
            headers.join(','),
            ...rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')),
          ].join('\n');
          downloadFile(
            `Apxio_CoreTeam_Holidays_CY${holYear}.csv`,
            csv,
            'text/csv;charset=utf-8;'
          );
          toast('Holidays Exported', `Downloaded CY ${holYear} CSV (${yearHolidays.length} holidays).`);
        };

        return (
          <div className="space-y-4 text-xs">
            <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${bdr}`}>
              <div>
                <h3 className="text-sm font-extrabold text-cyan-400 flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4" /> {agencyProfile.tradeName || 'Apxio'} Holiday Calendar — CY {holYear} ({yearHolidays.length})
                </h3>
                <p className={`text-[11px] mt-0.5 ${muted}`}>
                  {mandatoryCount} Mandatory • {optionalCount} Optional • Synced across HQ, Core Team Attendance &amp; Core Team ESS
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={holYear}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setHolYear(y);
                    setHolDraft((p) => ({ ...p, dateIso: `${y}-01-26` }));
                  }}
                  className={`rounded-xl border px-3 py-1.5 font-mono font-bold ${inp}`}
                >
                  {getDynamicYearRange(currentCalYear).map((y) => (
                    <option key={y} value={y}>CY {y}</option>
                  ))}
                </select>
                <select
                  value={holOfficeFilter}
                  onChange={(e) => setHolOfficeFilter(e.target.value)}
                  className={`rounded-xl border px-3 py-1.5 font-bold ${inp}`}
                >
                  <option value="ALL">All Offices</option>
                  {agencyOffices.map((o) => (
                    <option key={o.id} value={o.officeLabel}>
                      {o.officeLabel} ({o.state})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={loadStandardYearHolidays}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 font-bold text-indigo-300 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Load Standard CY {holYear}
                </button>
                <button
                  type="button"
                  onClick={exportHolidaysCsv}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
                >
                  <Download className="w-3.5 h-3.5" /> Export CY {holYear}
                </button>
              </div>
            </div>

            {/* Add / Edit Holiday Form */}
            <form onSubmit={saveHoliday} className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end ${bdr}`}>
              <div className="sm:col-span-3">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Holiday Date *</label>
                <DatePicker
                  value={holDraft.dateIso}
                  onChange={(iso) => setHolDraft({ ...holDraft, dateIso: iso })}
                  dark={dark}
                />
              </div>
              <div className="sm:col-span-4">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Holiday Name *</label>
                <input
                  required
                  placeholder="e.g. Republic Day / Diwali / Eid"
                  value={holDraft.name}
                  onChange={(e) => setHolDraft({ ...holDraft, name: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Type</label>
                <select
                  value={holDraft.type}
                  onChange={(e) =>
                    setHolDraft({ ...holDraft, type: e.target.value as 'Mandatory' | 'Optional' })
                  }
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  <option value="Mandatory">Mandatory</option>
                  <option value="Optional">Optional (OPT)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Office Scope</label>
                <select
                  value={holDraft.officeScope}
                  onChange={(e) => setHolDraft({ ...holDraft, officeScope: e.target.value })}
                  className={`w-full rounded-xl border px-2 py-2 ${inp}`}
                >
                  <option value="ALL">All Offices</option>
                  {agencyOffices.map((o) => (
                    <option key={o.id} value={o.officeLabel}>
                      {o.officeLabel}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-1 flex justify-end gap-1">
                {editingHolId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingHolId(null);
                      setHolDraft((p) => ({ ...p, name: '' }));
                    }}
                    className={`rounded-xl border px-2 py-2 text-[10px] font-bold cursor-pointer ${bdr}`}
                  >
                    ×
                  </button>
                )}
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {editingHolId ? 'Save' : 'Add'}
                </button>
              </div>
            </form>

            {/* Holidays Table */}
            <div className={`rounded-2xl border overflow-x-auto ${bdr}`}>
              <table className="w-full text-left text-xs">
                <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Day</th>
                    <th className="p-3">Holiday Name</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Office / Branch</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {yearHolidays.map((h) => {
                    const dt = new Date(`${h.dateIso}T00:00:00`);
                    const dayStr = Number.isNaN(dt.getTime())
                      ? '—'
                      : dt.toLocaleDateString('en-IN', { weekday: 'short' });
                    return (
                      <tr key={h.id}>
                        <td className="p-3 font-mono font-bold">{h.dateIso}</td>
                        <td className={`p-3 ${muted}`}>{dayStr}</td>
                        <td className="p-3 font-bold">{h.name}</td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              h.type === 'Mandatory'
                                ? 'bg-indigo-500/15 text-indigo-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {h.type}
                          </span>
                        </td>
                        <td className="p-3">{h.officeScope === 'ALL' ? 'All Offices' : h.officeScope}</td>
                        <td className="p-3 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingHolId(h.id);
                              setHolDraft({
                                dateIso: h.dateIso,
                                name: h.name,
                                type: h.type,
                                officeScope: h.officeScope,
                              });
                            }}
                            className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                            aria-label="Edit Holiday"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                          </button>
                          {confirmDelHolId === h.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                updateBundle((prev) => ({
                                  ...prev,
                                  hqHolidays: prev.hqHolidays.filter((x) => x.id !== h.id),
                                }));
                                setConfirmDelHolId(null);
                                toast('Holiday Deleted', `Removed ${h.name}.`, 'warning');
                              }}
                              onBlur={() => setConfirmDelHolId(null)}
                              className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Confirm?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDelHolId(h.id)}
                              className="rounded-lg bg-rose-500/15 p-1 text-rose-400 cursor-pointer"
                              aria-label="Delete Holiday"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {yearHolidays.length === 0 && (
                    <tr>
                      <td colSpan={6} className={`p-8 text-center ${muted}`}>
                        No holidays published for <strong>CY {holYear}</strong> ({holOfficeFilter === 'ALL' ? 'All Offices' : holOfficeFilter}). Add one above or click <strong>Load Standard CY {holYear}</strong>.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

    </div>
  );
};
