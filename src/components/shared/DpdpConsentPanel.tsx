import React, { useState } from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import type { Associate } from '../../types/hrms.types';
import {
  DPDP_LANGUAGE_OPTIONS,
  DPDP_LOCALIZED_NOTICES,
  DPDP_OPTIONAL_PURPOSES,
  DPDP_PURPOSES,
  getLatestConsentStatus,
  useDpdpConsentStore,
  type DpdpLanguageCode,
  type DpdpPurposeKey,
} from '../../services/dpdpConsent.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
export interface DpdpConsentPanelProps {
  dark: boolean;
  entityType: 'associate' | 'coreTeam';
  member: Associate;
  onActionLog?: (msg: string) => void;
  onCoreConsentGranted?: (noticeVersion: string) => void;
}
/**
 * Unified DPDP Act 2023 Self-Service Privacy & Consent Card.
 * Single 1-click consent control aligned identically across Associate ESS & Core Team ESS.
 */
export const DpdpConsentPanel: React.FC<DpdpConsentPanelProps> = ({
  dark,
  entityType,
  member,
  onActionLog,
  onCoreConsentGranted,
}) => {
  const { toast } = useWorkspace();
  const {
    policy: dpdpPolicy,
    consents: dpdpConsents,
    nominees,
    recordConsent: recordDpdpConsent,
    setNominee,
  } = useDpdpConsentStore();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const existingNominee = nominees[member.id];
  const [language, setLanguage] = useState<DpdpLanguageCode>('en');
  const [nomineeName, setNomineeName] = useState(existingNominee?.nomineeName ?? '');
  const [nomineeRelation, setNomineeRelation] = useState(existingNominee?.relationship ?? '');
  const [nomineeContact, setNomineeContact] = useState(existingNominee?.contact ?? '');
  const isCore = entityType === 'coreTeam';
  const refId = member.empCode || member.applicationRef || (isCore ? 'CORE' : 'EMP');
  const visiblePurposes = isCore
    ? DPDP_PURPOSES.filter((p) => p.key !== 'client_sharing')
    : DPDP_PURPOSES;
  const latestEntries = visiblePurposes.map((p) =>
    getLatestConsentStatus(dpdpConsents, member.id, p.key)
  );
  const allGranted =
    visiblePurposes.length > 0 && latestEntries.every((e) => e?.status === 'Granted');
  const lastUpdatedIso = latestEntries
    .map((e) => e?.updatedAtIso ?? '')
    .filter(Boolean)
    .sort()
    .pop();
  const toggleUnifiedConsent = (): void => {
    const nextStatus = allGranted ? 'Withdrawn' : 'Granted';
    recordDpdpConsent({
      subjectType: entityType,
      subjectId: member.id,
      subjectRef: refId,
      subjectName: member.fullName,
      purpose: 'mandatory_employment_notice',
      status: nextStatus,
      source: 'ESS',
      note: 'Synced from Profile Privacy Panel',
    });
    visiblePurposes.forEach((p) => {
      recordDpdpConsent({
        subjectType: entityType,
        subjectId: member.id,
        subjectRef: refId,
        subjectName: member.fullName,
        purpose: p.key,
        status: nextStatus,
        source: 'ESS',
      });
    });
    if (nextStatus === 'Granted') {
      onCoreConsentGranted?.(dpdpPolicy.noticeVersion);
    }
    onActionLog?.(`${nextStatus} unified DPDP Act 2023 Consent (${dpdpPolicy.noticeVersion})`);
    toast(
      nextStatus === 'Granted' ? 'DPDP Consent Granted' : 'DPDP Consent Withdrawn',
      nextStatus === 'Granted'
        ? `Your DPDP Act 2023 consent (${dpdpPolicy.noticeVersion}) has been recorded.`
        : 'Your privacy consent has been withdrawn.'
    );
  };
  const toggleOptionalPurpose = (purposeKey: DpdpPurposeKey, title: string): void => {
    const cur = getLatestConsentStatus(dpdpConsents, member.id, purposeKey);
    const nextStatus = cur?.status === 'Granted' ? 'Withdrawn' : 'Granted';
    recordDpdpConsent({
      subjectType: entityType,
      subjectId: member.id,
      subjectRef: refId,
      subjectName: member.fullName,
      purpose: purposeKey,
      status: nextStatus,
      source: 'ESS',
      note: 'Updated from Profile Privacy Preferences',
    });
    onActionLog?.(`${nextStatus} optional DPDP preference: ${title}`);
    toast(
      nextStatus === 'Granted' ? 'Preference Enabled' : 'Preference Withdrawn',
      `${title} is now ${nextStatus}.`
    );
  };
  return (
    <div className={`rounded-2xl border p-5 space-y-3 text-xs ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-emerald-400 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>My Privacy &amp; DPDP Consent ({dpdpPolicy.noticeVersion})</span>
          </div>
          <div className={`text-[10px] mt-0.5 ${muted}`}>
            Grievance Officer: {dpdpPolicy.grievanceOfficerName} ({dpdpPolicy.grievanceOfficerEmail})
            {allGranted && lastUpdatedIso
              ? ` • Consent recorded on ${lastUpdatedIso.slice(0, 10)}`
              : ' • Covers payroll, KYC/BGV, statutory filings & group insurance'}
          </div>
        </div>
        <button
          type="button"
          onClick={toggleUnifiedConsent}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer shrink-0 transition ${
            allGranted
              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 hover:bg-rose-500/15 hover:text-rose-400 hover:border-rose-500/40'
              : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          {allGranted ? 'Consent Granted (Withdraw)' : 'Grant DPDP Consent'}
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {visiblePurposes.map((p) => (
          <div key={p.key} className={`rounded-xl border px-3 py-2 ${bdr}`}>
            <div className="font-bold text-[11px] flex items-center gap-1.5">
              <span className="truncate">{p.title}</span>
              {p.mandatoryForPayroll && (
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300 shrink-0">
                  Core
                </span>
              )}
            </div>
            <div className={`text-[10px] mt-0.5 ${muted}`}>{p.desc}</div>
          </div>
        ))}
      </div>
      {/* Multilingual Eighth Schedule Notice Switcher (DPDP Rules 2025 Rule 3) */}
      <div className={`pt-2 border-t space-y-2 ${bdr}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[11px] text-indigo-400">
            Privacy Notice Language (English &amp; Eighth Schedule)
          </span>
          <select
            aria-label="Select DPDP Notice Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as DpdpLanguageCode)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${inp}`}
          >
            {DPDP_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeLabel}
              </option>
            ))}
          </select>
        </div>
        <div className={`rounded-xl border p-3 space-y-1 text-[11px] ${bdr}`}>
          <div className="font-bold text-indigo-300">{DPDP_LOCALIZED_NOTICES[language].heading}</div>
          <p className={`leading-relaxed ${muted}`}>{DPDP_LOCALIZED_NOTICES[language].summary}</p>
          <p className={`text-[10px] ${muted}`}>{DPDP_LOCALIZED_NOTICES[language].withdrawHint}</p>
        </div>
      </div>
      {/* Section 14 Data Principal Nominee Editor */}
      <div className={`pt-2 border-t space-y-2 ${bdr}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[11px] text-violet-400">
            Data Principal Nominee (DPDP Act 2023 Section 14)
          </span>
          {existingNominee && (
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
              Saved: {existingNominee.nomineeName} ({existingNominee.relationship})
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input
            value={nomineeName}
            onChange={(e) => setNomineeName(e.target.value)}
            placeholder="Nominee Full Name"
            className={`rounded-lg border px-2.5 py-1.5 ${inp}`}
          />
          <input
            value={nomineeRelation}
            onChange={(e) => setNomineeRelation(e.target.value)}
            placeholder="Relationship"
            className={`rounded-lg border px-2.5 py-1.5 ${inp}`}
          />
          <input
            value={nomineeContact}
            onChange={(e) => setNomineeContact(e.target.value)}
            placeholder="Mobile / Email"
            className={`rounded-lg border px-2.5 py-1.5 ${inp}`}
          />
          <button
            type="button"
            disabled={!nomineeName.trim()}
            onClick={() => {
              setNominee(member.id, nomineeName, nomineeRelation || 'Family', nomineeContact);
              onActionLog?.(`Updated DPDP Sec. 14 Nominee (${nomineeName.trim()})`);
              toast('DPDP Nominee Saved', `${nomineeName.trim()} recorded under DPDP Section 14.`);
            }}
            className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
          >
            Save Nominee
          </button>
        </div>
      </div>
      <div className={`pt-2 border-t space-y-2 ${bdr}`}>
        <div className="font-bold text-[11px] text-cyan-400">
          Optional Consent Preferences (Synced with First-Login Privacy Gate)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {DPDP_OPTIONAL_PURPOSES.map((opt) => {
            const granted = getLatestConsentStatus(dpdpConsents, member.id, opt.key)?.status === 'Granted';
            return (
              <label
                key={opt.key}
                className={`rounded-xl border px-3 py-2 flex items-start justify-between gap-2 cursor-pointer ${bdr}`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-[11px]">{opt.title}</div>
                  <div className={`text-[10px] mt-0.5 ${muted}`}>{opt.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={granted}
                  onChange={() => toggleOptionalPurpose(opt.key, opt.title)}
                  className="mt-1 h-4 w-4 accent-emerald-500 rounded shrink-0"
                />
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};