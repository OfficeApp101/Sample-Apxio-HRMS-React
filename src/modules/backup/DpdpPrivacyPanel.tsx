import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { downloadFile } from '../../engine/formatters';
import {
  DPDP_MILESTONE_ISO,
  DPDP_PURPOSES,
  anonymizeCandidateRecord,
  buildDataPrincipalDossier,
  computeDpdpReadinessSummary,
  findRetentionExpiredCandidates,
  getLatestConsentStatus,
  useDpdpConsentStore,
} from '../../services/dpdpConsent.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { NumberInput } from '../../components/ui/NumberInput';

export const DpdpPrivacyPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    associates,
    candidates,
    setCandidates,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { policy, consents, updatePolicy, recordConsent } = useDpdpConsentStore();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [confirmAnonAll, setConfirmAnonAll] = useState(false);
  const [selectedAscId, setSelectedAscId] = useState<string>(
    associates.find((a) => a.status !== 'Pre-Joining')?.id ?? ''
  );

  const today = getTodayIso();
  const confirmed = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );
  const activeAsc = confirmed.find((a) => a.id === selectedAscId) ?? confirmed[0];

  const readiness = useMemo(
    () =>
      computeDpdpReadinessSummary({
        associates,
        candidates,
        consents,
        retentionDays: policy.droppedCandidateRetentionDays,
        todayIso: today,
      }),
    [associates, candidates, consents, policy.droppedCandidateRetentionDays, today]
  );

  const expiredDropped = useMemo(
    () =>
      findRetentionExpiredCandidates(
        candidates,
        policy.droppedCandidateRetentionDays,
        today
      ),
    [candidates, policy.droppedCandidateRetentionDays, today]
  );

  const anonymizeBatch = (ids: string[]): void => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setCandidates((prev) =>
      prev.map((c) => (idSet.has(c.id) ? anonymizeCandidateRecord(c, today) : c))
    );
    logAudit(
      activeUser.fullName,
      `DPDP Retention: Anonymized PII for ${ids.length} expired dropped candidate(s) (>${policy.droppedCandidateRetentionDays}d)`
    );
    setConfirmAnonAll(false);
    toast(
      'PII Anonymized',
      `Redacted personal identifiers for ${ids.length} dropped candidate(s) while preserving hiring metrics.`
    );
  };

  return (
    <div className="space-y-4 text-xs">
      {/* DPDP Readiness Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
        <div className={`rounded-xl border p-3 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>DPDP Milestone ({DPDP_MILESTONE_ISO})</span>
          <strong className="text-sm text-indigo-400">{readiness.daysToMilestone} days left</strong>
        </div>
        <div className={`rounded-xl border p-3 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Consented Associates</span>
          <strong className="text-sm text-emerald-400">
            {readiness.associatesWithAnyConsent} / {readiness.totalConfirmed}
          </strong>
        </div>
        <div className={`rounded-xl border p-3 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Expired Dropped PII</span>
          <strong className={`text-sm ${readiness.expiredDroppedCount > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
            {readiness.expiredDroppedCount} Pending
          </strong>
        </div>
        <div className={`rounded-xl border p-3 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Withdrawn / Redacted</span>
          <strong className="text-sm text-cyan-400">
            {readiness.activeWithdrawnCount} / {readiness.alreadyAnonymizedCount}
          </strong>
        </div>
      </div>

      {/* Retention Policy & Grievance Officer */}
      <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
        <div className="font-extrabold text-indigo-400 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4" /> DPDP Retention Policy &amp; Grievance Officer
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
              Dropped Candidate Retention (Days)
            </label>
            <NumberInput
              min={15}
              max={730}
              value={policy.droppedCandidateRetentionDays}
              onValueChange={(v) =>
                updatePolicy({ droppedCandidateRetentionDays: Math.max(15, Math.round(v)) })
              }
              className={`w-full rounded-xl border px-2.5 py-1.5 font-mono font-bold ${inp}`}
            />
          </div>
          <div>
            <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
              Grievance Officer Name
            </label>
            <input
              value={policy.grievanceOfficerName}
              onChange={(e) => updatePolicy({ grievanceOfficerName: e.target.value })}
              className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
            />
          </div>
          <div>
            <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
              Privacy / Grievance Email
            </label>
            <input
              type="email"
              value={policy.grievanceOfficerEmail}
              onChange={(e) => updatePolicy({ grievanceOfficerEmail: e.target.value })}
              className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
            />
          </div>
        </div>
        <div className={`text-[10px] ${muted}`}>
          Notice Version: <span className="font-mono">{policy.noticeVersion}</span> • Statutory Payroll/Tax records retained for {policy.statutoryRecordsRetentionYears} years under EPFO / IT Act / Labour Codes (exempt from premature erasure).
        </div>
      </div>

      {/* Dropped-Candidate Retention & Anonymization Queue */}
      <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
            <UserX className="w-4 h-4" /> Dropped-Candidate Anonymization Queue ({expiredDropped.length})
          </div>
          {expiredDropped.length > 0 && (
            confirmAnonAll ? (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmAnonAll(false)}
                  className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => anonymizeBatch(expiredDropped.map((c) => c.id))}
                  className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
                >
                  Confirm Anonymize ({expiredDropped.length})
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAnonAll(true)}
                className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
              >
                Anonymize All Expired
              </button>
            )
          )}
        </div>
        {expiredDropped.length === 0 ? (
          <div className={`rounded-lg border border-dashed px-3 py-2.5 text-[11px] flex items-center gap-1.5 ${bdr} text-emerald-400`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            All dropped candidates are within the {policy.droppedCandidateRetentionDays}-day window or already anonymized.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-36 overflow-auto">
            {expiredDropped.map((c) => (
              <div
                key={c.id}
                className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
              >
                <div>
                  <span className="font-bold">{c.fullName}</span>{' '}
                  <span className="font-mono text-[10px] text-indigo-400">({c.applicationRef})</span>{' '}
                  <span className={muted}>• Created {c.createdAt || '—'} • {c.clientName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => anonymizeBatch([c.id])}
                  className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-300 cursor-pointer"
                >
                  Anonymize PII
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Consent Ledger & Right-to-Access Data Dossier Export */}
      <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-cyan-400 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" /> Consent Ledger &amp; Data Principal Export
          </div>
          {activeAsc && (
            <button
              type="button"
              onClick={() => {
                const dossier = buildDataPrincipalDossier(
                  activeAsc,
                  consents,
                  new Date().toISOString()
                );
                downloadFile(dossier.filename, dossier.content, 'application/json');
                logAudit(
                  activeUser.fullName,
                  `DPDP Data Export: Downloaded Data Principal Dossier for ${activeAsc.fullName} (${activeAsc.empCode})`
                );
                toast('Data Dossier Exported', `Saved ${dossier.filename} & logged to Audit Trail.`);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
            >
              <Download className="w-3 h-3" /> Export Access Dossier (.json)
            </button>
          )}
        </div>

        {!activeAsc ? (
          <div className={`text-[11px] ${muted}`}>No confirmed associates available yet.</div>
        ) : (
          <>
            <select
              value={activeAsc.id}
              onChange={(e) => setSelectedAscId(e.target.value)}
              className={`w-full rounded-xl border px-3 py-1.5 font-semibold ${inp}`}
            >
              {confirmed.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName} ({a.empCode}) — {a.clientName}
                </option>
              ))}
            </select>

            <div className="space-y-1.5">
              {DPDP_PURPOSES.map((p) => {
                const latest = getLatestConsentStatus(consents, activeAsc.id, p.key);
                const isGranted = latest?.status === 'Granted';
                return (
                  <div
                    key={p.key}
                    className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        <span>{p.title}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            isGranted
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : latest?.status === 'Withdrawn'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-slate-500/20 text-slate-300'
                          }`}
                        >
                          {latest?.status ?? 'Not Recorded'}
                        </span>
                      </div>
                      <div className={`text-[10px] ${muted}`}>{p.desc}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          recordConsent({
                            subjectType: 'associate',
                            subjectId: activeAsc.id,
                            subjectRef: activeAsc.empCode || activeAsc.applicationRef || 'EMP',
                            subjectName: activeAsc.fullName,
                            purpose: p.key,
                            status: 'Granted',
                            source: 'HR Ops',
                          });
                          logAudit(activeUser.fullName, `DPDP Consent Granted (${p.key}) for ${activeAsc.fullName}`);
                        }}
                        className="rounded-lg bg-emerald-600/80 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        Grant
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          recordConsent({
                            subjectType: 'associate',
                            subjectId: activeAsc.id,
                            subjectRef: activeAsc.empCode || activeAsc.applicationRef || 'EMP',
                            subjectName: activeAsc.fullName,
                            purpose: p.key,
                            status: 'Withdrawn',
                            source: 'HR Ops',
                          });
                          logAudit(activeUser.fullName, `DPDP Consent Withdrawn (${p.key}) for ${activeAsc.fullName}`);
                        }}
                        className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2 py-1 text-[10px] font-bold text-rose-300 cursor-pointer"
                      >
                        Withdraw
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
