import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  DPDP_LANGUAGE_OPTIONS,
  DPDP_LOCALIZED_NOTICES,
  DPDP_OPTIONAL_PURPOSES,
  DPDP_PURPOSES,
  hasAcknowledgedNoticeVersion,
  useDpdpConsentStore,
  type DpdpLanguageCode,
  type DpdpPurposeKey,
} from '../../services/dpdpConsent.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
export interface DpdpFirstLoginGateProps {
  dark: boolean;
  subjectId: string;
  subjectRef: string;
  subjectName: string;
  portalType: 'associate' | 'coreTeam' | 'advisor';
  isPreJoining?: boolean;
  children: React.ReactNode;
}
export const DpdpFirstLoginGate: React.FC<DpdpFirstLoginGateProps> = ({
  dark,
  subjectId,
  subjectRef,
  subjectName,
  portalType,
  isPreJoining = false,
  children,
}) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const { policy, consents, recordConsent, submitRightsRequest, setNominee } = useDpdpConsentStore();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [language, setLanguage] = useState<DpdpLanguageCode>('en');
  const [nomineeName, setNomineeName] = useState('');
  const [nomineeRelation, setNomineeRelation] = useState('');
  const [nomineeContact, setNomineeContact] = useState('');
  const [noticeChecked, setNoticeChecked] = useState(false);
  const [optionalChoices, setOptionalChoices] = useState<Record<string, boolean>>({});
  const [rightsOpen, setRightsOpen] = useState(false);
  const [rightsType, setRightsType] = useState<'Access' | 'Correction' | 'Erasure'>('Access');
  const [rightsNote, setRightsNote] = useState('');
  const [adminBypass, setAdminBypass] = useState(false);
  const isSec6ContractBasis = isPreJoining || portalType === 'advisor';
  const acknowledged = useMemo(
    () => hasAcknowledgedNoticeVersion(consents, subjectId, policy.noticeVersion),
    [consents, subjectId, policy.noticeVersion]
  );
  if (acknowledged || adminBypass) {
    return <>{children}</>;
  }
  const subjectType = isPreJoining ? 'candidate' : portalType;
  const source = isPreJoining ? 'Pre-Joining' : 'ESS';
  const handleContinue = (): void => {
    if (!noticeChecked) return;
    recordConsent({
      subjectType,
      subjectId,
      subjectRef,
      subjectName,
      purpose: 'mandatory_employment_notice',
      status: 'Granted',
      source,
      languageCode: language,
      note: isSec6ContractBasis
        ? `Section 6 Explicit Consent (${language.toUpperCase()}) — Pre-Joining / Consultancy Contract`
        : `Section 7(i) Legitimate Employment Use Notice Acknowledged (${language.toUpperCase()})`,
    });
    if (nomineeName.trim()) {
      setNominee(subjectId, nomineeName, nomineeRelation || 'Family', nomineeContact);
    }
    const corePurposes = DPDP_PURPOSES.filter(
      (p) => p.mandatoryForPayroll && (portalType !== 'coreTeam' || p.key !== 'client_sharing')
    );
    corePurposes.forEach((cp) => {
      recordConsent({
        subjectType,
        subjectId,
        subjectRef,
        subjectName,
        purpose: cp.key,
        status: 'Granted',
        source,
        note: 'Auto-synced from First-Login DPDP Notice Acknowledgement',
      });
    });
    DPDP_OPTIONAL_PURPOSES.forEach((opt) => {
      const granted = Boolean(optionalChoices[opt.key]);
      recordConsent({
        subjectType,
        subjectId,
        subjectRef,
        subjectName,
        purpose: opt.key as DpdpPurposeKey,
        status: granted ? 'Granted' : 'Withdrawn',
        source,
        note: 'First-Login DPDP Gate Selection',
      });
    });
    logAudit(
      subjectName,
      `Acknowledged DPDP Privacy Notice ${policy.noticeVersion} (${portalType})`
    );
    toast(
      'Privacy Notice Acknowledged',
      `Your preferences under ${policy.noticeVersion} have been logged securely.`
    );
  };
  const handleRightsSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    submitRightsRequest({
      subjectId,
      subjectRef,
      subjectName,
      portalType,
      requestType: rightsType,
      details: rightsNote.trim() || `${rightsType} request raised from DPDP Privacy Gate`,
    });
    logAudit(subjectName, `Submitted DPDP Data Principal ${rightsType} Request`);
    toast('Privacy Request Logged', `Your ${rightsType} request has been routed to the Grievance Officer.`);
    setRightsNote('');
    setRightsOpen(false);
  };
  return (
    <div className="max-w-3xl mx-auto my-4 space-y-4">
      <div className={`rounded-2xl border p-6 space-y-5 ${card}`}>
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4 border-inherit">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-500/15 p-2.5 text-indigo-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold">
                  DPDP Act 2023 — Privacy Notice &amp; Consent Preferences
                </h2>
                <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-bold text-indigo-400">
                  {policy.noticeVersion}
                </span>
              </div>
              <p className={`text-xs mt-1 ${muted}`}>
                Welcome, <strong>{subjectName}</strong> ({subjectRef}). Please review how your data is processed before accessing your portal tools.
              </p>
            </div>
          </div>
          {activeUser.role === 'Super Admin' && (
            <button
              type="button"
              onClick={() => setAdminBypass(true)}
              className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} ${muted} hover:text-indigo-400`}
            >
              Super Admin Preview Bypass →
            </button>
          )}
        </div>
        {/* Multilingual Language Picker (DPDP Rules 2025 — Eighth Schedule) */}
        <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <span className="text-[11px] font-bold text-indigo-400">
            Notice Language (DPDP Sec. 5(3) — English &amp; Eighth Schedule):
          </span>
          <select
            aria-label="Select DPDP Notice Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as DpdpLanguageCode)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${inp}`}
          >
            {DPDP_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeLabel}
              </option>
            ))}
          </select>
        </div>
        {language !== 'en' && (
          <div className={`rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3.5 space-y-1.5 text-xs`}>
            <div className="font-extrabold text-indigo-300">{DPDP_LOCALIZED_NOTICES[language].heading}</div>
            <p className="leading-relaxed">{DPDP_LOCALIZED_NOTICES[language].summary}</p>
            <p className={`text-[11px] ${muted}`}>{DPDP_LOCALIZED_NOTICES[language].withdrawHint}</p>
          </div>
        )}
        {/* Section 1: Mandatory Legal Notice */}
        <div className={`rounded-xl border p-4 space-y-2.5 ${bdr}`}>
          <div className="flex items-center gap-2 text-xs font-extrabold text-cyan-400">
            <FileText className="w-4 h-4" />
            {isSec6ContractBasis
              ? '1. Mandatory Hiring / Consultancy Data Notice (DPDP Section 6)'
              : '1. Mandatory Employment Data Notice (DPDP Section 7(i) — Legitimate Use)'}
          </div>
          <p className={`text-xs leading-relaxed ${muted}`}>
            {isSec6ContractBasis
              ? 'To evaluate your onboarding/consultancy engagement, verify KYC & bank details, issue agreements, and process TDS (Section 194J / 192) or statutory onboarding forms, Apxio processes your identity, contact, tax, and banking information strictly for contract performance and legal compliance.'
              : 'Under Section 7(i) of the Digital Personal Data Protection Act, 2023, processing your personal data for salary payroll, EPF, ESIC, Professional Tax, LWF, Income Tax TDS (Form 16/24Q), attendance, BGV, POSH compliance, and client site deployment is a legitimate employment use required by law.'}
          </p>
          <p className={`text-[11px] ${muted}`}>
            Statutory payroll &amp; tax records are retained for <strong>{policy.statutoryRecordsRetentionYears} years</strong> as required under Indian Labour &amp; Income Tax laws.
          </p>
          <label className="flex items-start gap-2.5 pt-1 cursor-pointer text-xs font-bold">
            <input
              type="checkbox"
              checked={noticeChecked}
              onChange={(e) => setNoticeChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-indigo-500 rounded"
            />
            <span>
              {isSec6ContractBasis
                ? 'I have read this Privacy Notice and give explicit consent for processing my onboarding / consultancy data.'
                : 'I acknowledge receipt of this Employment Privacy Notice (required to unlock portal tools).'}
            </span>
          </label>
        </div>
        {/* Optional Data Principal Nominee (DPDP Act 2023 Sec. 14) */}
        <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
          <div className="text-xs font-extrabold text-violet-400">
            Optional: Designate a Data Principal Nominee (DPDP Section 14)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <input
              value={nomineeName}
              onChange={(e) => setNomineeName(e.target.value)}
              placeholder="Nominee Full Name (Optional)"
              className={`rounded-lg border px-2.5 py-1.5 ${inp}`}
            />
            <input
              value={nomineeRelation}
              onChange={(e) => setNomineeRelation(e.target.value)}
              placeholder="Relationship (e.g. Spouse / Parent)"
              className={`rounded-lg border px-2.5 py-1.5 ${inp}`}
            />
            <input
              value={nomineeContact}
              onChange={(e) => setNomineeContact(e.target.value)}
              placeholder="Nominee Mobile / Email"
              className={`rounded-lg border px-2.5 py-1.5 ${inp}`}
            />
          </div>
        </div>
        {/* Section 2: Strictly Optional Toggles */}
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div>
            <div className="text-xs font-extrabold text-emerald-400">
              2. Strictly Optional Preferences (Default OFF — Leaving All Off Never Blocks Access)
            </div>
            <div className={`text-[11px] ${muted}`}>
              You may grant or withdraw any of these optional consents at any time from your Profile → Privacy tab.
            </div>
          </div>
          <div className="space-y-2">
            {DPDP_OPTIONAL_PURPOSES.map((opt) => (
              <label
                key={opt.key}
                className={`flex items-start justify-between gap-3 rounded-xl border p-3 cursor-pointer ${bdr}`}
              >
                <div>
                  <div className="text-xs font-bold">{opt.title}</div>
                  <div className={`text-[11px] ${muted}`}>{opt.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(optionalChoices[opt.key])}
                  onChange={(e) =>
                    setOptionalChoices((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                  }
                  className="mt-1 h-4 w-4 accent-emerald-500 rounded shrink-0"
                />
              </label>
            ))}
          </div>
        </div>
        {/* Safe-Harbour Footer: Grievance Officer + Rights Request */}
        <div className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-[11px] ${bdr}`}>
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-indigo-400 shrink-0" />
            <div>
              <span className="font-bold">Grievance Officer / DPO:</span> {policy.grievanceOfficerName} (
              <span className="font-mono text-indigo-400">{policy.grievanceOfficerEmail}</span>)
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRightsOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 font-bold text-indigo-400 hover:bg-indigo-500/20 cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5" /> Raise Data Rights Request
          </button>
        </div>
        {rightsOpen && (
          <form onSubmit={handleRightsSubmit} className={`rounded-xl border p-4 space-y-3 text-xs ${bdr}`}>
            <div className="font-extrabold">Exercise Your DPDP Rights (Always Accessible)</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['Access', 'Correction', 'Erasure'] as const).map((rt) => (
                <button
                  key={rt}
                  type="button"
                  onClick={() => setRightsType(rt)}
                  className={`rounded-lg border px-3 py-1.5 font-bold cursor-pointer ${
                    rightsType === rt ? 'bg-indigo-600 text-white border-indigo-500' : bdr
                  }`}
                >
                  Right to {rt}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={rightsNote}
              onChange={(e) => setRightsNote(e.target.value)}
              placeholder="Describe your request (note: statutory payroll/PF/tax records are retained for 8 years by law)..."
              className={`w-full rounded-xl border p-2.5 text-xs ${inp}`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRightsOpen(false)}
                className={`rounded-lg border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                Submit Rights Request
              </button>
            </div>
          </form>
        )}
        {/* Continue CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className={`text-[11px] flex items-center gap-1.5 ${muted}`}>
            <Lock className="w-3.5 h-3.5" />
            Portal tools unlock immediately after acknowledging Section 1.
          </div>
          <button
            type="button"
            disabled={!noticeChecked}
            onClick={handleContinue}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-5 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" /> Acknowledge &amp; Continue to Portal
          </button>
        </div>
      </div>
    </div>
  );
};