import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AnyLetterKey,
  JoiningKitDocKey,
} from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { JOINING_KIT_META } from '../../config/documents.config';
import {
  buildBrandedLetterHtml,
  openBrandedPrintWindow,
} from '../../engine/brandedPrint.engine';
import { buildFullJoiningKitBundleHtml } from '../../engine/joiningKitPrint.engine';
import { openOfficialJoiningKitPdf } from '../../engine/officialPdfForms.engine';
import { downloadFile } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import { LETTER_MERGE_TOKENS, extractLetterTemplateFromFile } from '../../services/customLetters.store';
import {
  useInternalStaff,
  type CoreCustomLetterTemplate,
  type InternalLetterRelease,
} from '../../services/internalStaff.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { useClickwrapSignatures } from '../../services/clickwrap.store';
import { Modal } from '../../components/ui/Modal';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { buildInternalEmployerClient } from './coreTeamHelpers';
import {
  CORE_DEFAULT_LETTER_TEMPLATES,
  CORE_LETTER_META,
  isCoreRepeatableLetter,
  renderCoreTeamLetter,
} from './coreTeamLetters.config';
import { DocumentVaultPanel } from '../../components/shared/DocumentVaultPanel';

interface CoreTeamLetterStudioPanelProps {
  dark: boolean;
  canApprove: boolean;
}

type StudioSubTab = 'studio' | 'letters' | 'kit' | 'vault';

const CORE_CLAUSE_CHIPS = [
  { id: 'joining_bonus', label: 'Joining Bonus', clause: '• Joining Bonus: One-time Joining Bonus payable with 1st full payroll cycle, subject to 6 months continuous service.' },
  { id: 'relocation', label: 'Relocation Assist', clause: '• Relocation Assistance: Actuals-based relocation reimbursement (up to policy cap) on valid GST travel/stay receipts.' },
  { id: 'notice_30', label: '30-Day Notice', clause: '• Notice Period: Either party may terminate employment with 30 calendar days written notice or basic salary in lieu thereof.' },
  { id: 'nda_asset', label: 'NDA & IT Assets', clause: '• Confidentiality & Company Assets: Strict adherence to internal NDA, DPDP Act 2023 & return of all IT hardware prior to F&F.' },
  { id: 'bgv_hold', label: 'BGV Conditional', clause: '• Background Verification: Continuation of employment remains contingent on satisfactory closure of identity & prior employment BGV.' },
] as const;

export const CoreTeamLetterStudioPanel: React.FC<CoreTeamLetterStudioPanelProps> = ({
  dark,
  canApprove,
}) => {
  const { activeCycle, minWagesConfig, agencyProfile, activeUser, logAudit, toast } = useWorkspace();
  const {
    staff,
    fnfs,
    letterReleases,
    coreLetterTemplates,
    coreCustomLetters,
    updateBundle,
  } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const { requestReSign: requestCoreReSign, getSignature: getCoreClickwrapSig } = useClickwrapSignatures();
  const [coreReSignModal, setCoreReSignModal] = useState<{
    docKey: JoiningKitDocKey;
    docTitle: string;
    reason: string;
  } | null>(null);

  const [subTab, setSubTab] = useState<StudioSubTab>('studio');
  const [selectedStaffId, setSelectedStaffId] = useState<string>(() => staff[0]?.id ?? '');
  const activeMember = staff.find((s) => s.id === selectedStaffId) ?? staff[0];

  const [selectedKey, setSelectedKey] = useState<AnyLetterKey>('offer');
  const [viewMode, setViewMode] = useState<'preview' | 'edit'>('preview');
  const [editorText, setEditorText] = useState<string>('');
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customForm, setCustomForm] = useState({
    title: '',
    subtitle: 'Core Team Policy Acknowledgement / Consent',
    code: 'CORE-CST',
    requiresAcceptance: true,
    body: `Date: {{TODAY}}\n\nTo,\n{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})\nDepartment: {{DEPARTMENT}}\n\nSubject: Policy Acknowledgement & Consent\n\nDear {{FULL_NAME}},\n\nI hereby acknowledge and agree to the internal policy guidelines issued by {{AGENCY_NAME}}.\n\nFor {{AGENCY_NAME}},\n{{SIGNATORY_NAME}}\n{{SIGNATORY_TITLE}}`,
  });
  const [selectedClauses, setSelectedClauses] = useState<string[]>([]);
  const [customClauseNote, setCustomClauseNote] = useState<string>('');

  const internalClient = useMemo(() => buildInternalEmployerClient(agencyProfile), [agencyProfile]);
  const isPreJoining = activeMember?.status === 'Pre-Joining';

  const isCustomKey = (k: AnyLetterKey): k is `custom:${string}` => k.startsWith('custom:');

  const currentCustomTemplate = useMemo(
    () =>
      isCustomKey(selectedKey)
        ? coreCustomLetters.find((c) => `custom:${c.id}` === selectedKey)
        : undefined,
    [selectedKey, coreCustomLetters]
  );

  const currentStdMeta = useMemo(
    () => (!isCustomKey(selectedKey) ? CORE_LETTER_META.find((m) => m.key === selectedKey) : undefined),
    [selectedKey]
  );

  const currentRawTemplate = useMemo(() => {
    if (isCustomKey(selectedKey)) {
      return currentCustomTemplate?.body ?? '';
    }
    return coreLetterTemplates[selectedKey] ?? CORE_DEFAULT_LETTER_TEMPLATES[selectedKey];
  }, [selectedKey, currentCustomTemplate, coreLetterTemplates]);

  useEffect(() => {
    setEditorText(currentRawTemplate);
  }, [currentRawTemplate, selectedKey]);

  // Pre-Joining rule parity: Pre-Joiners can ONLY access Conditional Offer Letter
  useEffect(() => {
    if (isPreJoining && selectedKey !== 'offer') {
      setSelectedKey('offer');
    }
  }, [isPreJoining, selectedKey]);

  const renderedPreview = useMemo(() => {
    if (!activeMember) return '';
    const base = renderCoreTeamLetter({
      template: editorText,
      member: activeMember,
      fnfs,
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
      agency: agencyProfile,
    });
    const extraLines: string[] = CORE_CLAUSE_CHIPS.filter((c) => selectedClauses.includes(c.id)).map((c) => c.clause);
    if (customClauseNote.trim()) {
      extraLines.push(`• Special Addendum: ${customClauseNote.trim()}`);
    }
    return extraLines.length > 0
      ? `${base}\n\n--- SPECIAL TERMS & ADDENDUM ---\n${extraLines.join('\n')}`
      : base;
  }, [editorText, activeMember, fnfs, activeCycle, minWagesConfig.table, agencyProfile, selectedClauses, customClauseNote]);

  const memberReleasesForKey = useMemo(() => {
    if (!activeMember) return [];
    return letterReleases
      .filter((r) => r.staffId === activeMember.id && r.letterKey === selectedKey)
      .sort((a, b) => b.occurrenceNo - a.occurrenceNo || b.version - a.version);
  }, [letterReleases, activeMember, selectedKey]);

  const latestRelease = memberReleasesForKey[0];

  const saveTemplateEdits = (): void => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can modify Core Team Letter Studio templates.', 'warning');
      return;
    }
    if (isCustomKey(selectedKey)) {
      if (currentCustomTemplate) {
        updateBundle((prev) => ({
          ...prev,
          coreCustomLetters: prev.coreCustomLetters.map((c) =>
            c.id === currentCustomTemplate.id ? { ...c, body: editorText } : c
          ),
        }));
        toast('Custom Letter Saved', `Updated template "${currentCustomTemplate.title}".`);
      }
      return;
    }
    updateBundle((prev) => ({
      ...prev,
      coreLetterTemplates: {
        ...prev.coreLetterTemplates,
        [selectedKey]: editorText,
      },
    }));
    logAudit(`${activeUser.fullName} (${activeUser.role})`, `Saved Core Team Letter Studio template (${selectedKey})`);
    toast('Core Template Saved', `${currentStdMeta?.title ?? selectedKey} template updated.`);
  };

  const resetTemplate = (): void => {
    if (isCustomKey(selectedKey)) return;
    const def = CORE_DEFAULT_LETTER_TEMPLATES[selectedKey];
    setEditorText(def);
    updateBundle((prev) => {
      const next = { ...prev.coreLetterTemplates };
      delete next[selectedKey];
      return { ...prev, coreLetterTemplates: next };
    });
    toast('Template Reset', 'Restored default Core Team corporate template.');
  };

  const printBranded = (rel?: InternalLetterRelease): void => {
    if (!activeMember) return;
    const title = rel?.title ?? (currentCustomTemplate?.title || currentStdMeta?.title || 'Core Team Letter');
    const subtitle = rel?.customSubtitle ?? (currentCustomTemplate?.subtitle || currentStdMeta?.subtitle);
    const code = rel?.customCode ?? (currentCustomTemplate?.code || currentStdMeta?.code);
    const requiresAcc = rel ? rel.requiresAcceptance : Boolean(currentCustomTemplate?.requiresAcceptance ?? currentStdMeta?.requiresAcceptanceBlock);
    const text = rel?.issuedText || renderedPreview;
    const html = buildBrandedLetterHtml({
      letterKey: rel?.letterKey ?? selectedKey,
      renderedText: text,
      associate: activeMember,
      cycle: rel?.cycle ?? activeCycle,
      agency: agencyProfile,
      minWagesTable: minWagesConfig.table,
      customTitle: title,
      customSubtitle: subtitle,
      customCode: code,
      requiresAcceptance: requiresAcc,
      ...(rel?.signedAtIso && rel?.auditHash
        ? {
            clickwrap: {
              id: rel.id,
              associateId: activeMember.id,
              empCodeOrRef: activeMember.empCode,
              signerName: rel.signerName || activeMember.fullName,
              docKind: 'letter',
              docKey: `${rel.letterKey}#${rel.occurrenceNo}`,
              docTitle: rel.title,
              signedAtIso: rel.signedAtIso,
              auditHash: rel.auditHash,
            },
          }
        : {}),
    });
    openBrandedPrintWindow(html);
  };

  const issueCardLetterOneClick = (
    letterKey: AnyLetterKey,
    mode: 'issue_or_reissue' | 'new_occurrence'
  ): void => {
    if (!activeMember) return;
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can issue Core Team letters.', 'warning');
      return;
    }
    if (isPreJoining && letterKey !== 'offer') {
      toast('Pre-Joining Rule', 'Pre-Joining Core Team members can only receive the Conditional Offer Letter until Day-1.', 'warning');
      return;
    }
    const meta = CORE_LETTER_META.find((m) => m.key === letterKey);
    if (!meta) return;
    const rawTpl = coreLetterTemplates[letterKey as keyof typeof coreLetterTemplates] ?? CORE_DEFAULT_LETTER_TEMPLATES[letterKey as keyof typeof CORE_DEFAULT_LETTER_TEMPLATES] ?? '';
    const rendered = renderCoreTeamLetter({
      template: rawTpl,
      member: activeMember,
      fnfs,
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
      agency: agencyProfile,
    });
    const rels = letterReleases
      .filter((r) => r.staffId === activeMember.id && r.letterKey === letterKey)
      .sort((a, b) => b.occurrenceNo - a.occurrenceNo || b.version - a.version);
    const latest = rels[0];
    const stamp = `${activeUser.fullName} (${activeUser.role})`;

    if (mode === 'issue_or_reissue' && latest) {
      const nextVer = latest.version + 1;
      updateBundle((prev) => ({
        ...prev,
        letterReleases: prev.letterReleases.map((r) =>
          r.id === latest.id
            ? {
                ...r,
                version: nextVer,
                status: 'Updated - Action Required',
                issuedText: rendered,
                releasedOn: getTodayIso(),
                releasedBy: stamp,
                signedAtIso: undefined,
                auditHash: undefined,
                associateNote: undefined,
              }
            : r
        ),
      }));
      logAudit(stamp, `Re-issued Core Team ${meta.title} (v${nextVer}) to ${activeMember.fullName}`);
      toast(`Re-Issued v${nextVer} to Core ESS`, `${meta.title} marked "Updated - Action Required" in Core ESS.`);
      return;
    }

    const nextOcc = latest ? latest.occurrenceNo + 1 : 1;
    const newRel: InternalLetterRelease = {
      id: mintId('CLR'),
      staffId: activeMember.id,
      empCode: activeMember.empCode,
      staffName: activeMember.fullName,
      letterKey,
      occurrenceNo: nextOcc,
      title: meta.title,
      customSubtitle: meta.subtitle,
      customCode: meta.code,
      requiresAcceptance: meta.requiresAcceptanceBlock,
      cycle: activeCycle,
      version: 1,
      status: 'Issued',
      issuedText: rendered,
      releasedOn: getTodayIso(),
      releasedBy: stamp,
    };
    updateBundle((prev) => ({
      ...prev,
      letterReleases: [...prev.letterReleases, newRel],
    }));
    logAudit(stamp, `Issued Core Team ${meta.title} (#${nextOcc} v1) to ${activeMember.fullName}`);
    toast('Issued to Core ESS', `${meta.title} is now live in Core Team ESS.`);
  };

  const issueLetterToEss = (mode: 'issue_or_reissue' | 'new_occurrence'): void => {
    if (!activeMember) return;
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can issue Core Team letters.', 'warning');
      return;
    }
    if (isPreJoining && selectedKey !== 'offer') {
      toast('Pre-Joining Rule', 'Pre-Joining Core Team members can only receive the Conditional Offer Letter until Day-1.', 'warning');
      return;
    }

    const baseTitle = currentCustomTemplate?.title || currentStdMeta?.title || String(selectedKey);
    const baseSubtitle = currentCustomTemplate?.subtitle || currentStdMeta?.subtitle;
    const baseCode = currentCustomTemplate?.code || currentStdMeta?.code;
    const requiresAcc = Boolean(
      currentCustomTemplate?.requiresAcceptance ?? currentStdMeta?.requiresAcceptanceBlock
    );
    const stamp = `${activeUser.fullName} (${activeUser.role})`;

    if (mode === 'issue_or_reissue' && latestRelease) {
      const nextVer = latestRelease.version + 1;
      updateBundle((prev) => ({
        ...prev,
        letterReleases: prev.letterReleases.map((r) =>
          r.id === latestRelease.id
            ? {
                ...r,
                version: nextVer,
                status: 'Updated - Action Required',
                issuedText: renderedPreview,
                releasedOn: getTodayIso(),
                releasedBy: stamp,
                signedAtIso: undefined,
                auditHash: undefined,
                associateNote: undefined,
              }
            : r
        ),
      }));
      logAudit(stamp, `Re-issued Core Team ${baseTitle} (v${nextVer}) to ${activeMember.fullName}`);
      toast(`Re-Issued v${nextVer} to Core ESS`, `${baseTitle} marked "Updated - Action Required" in Core Team ESS.`);
      return;
    }

    const nextOcc =
      mode === 'new_occurrence' && latestRelease ? latestRelease.occurrenceNo + 1 : 1;
    const created: InternalLetterRelease = {
      id: `cltr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      staffId: activeMember.id,
      empCode: activeMember.empCode || activeMember.applicationRef || 'CORE',
      staffName: activeMember.fullName,
      letterKey: selectedKey,
      title: baseTitle,
      customSubtitle: baseSubtitle,
      customCode: baseCode,
      cycle: activeCycle,
      occurrenceNo: nextOcc,
      version: 1,
      status: 'Issued',
      issuedText: renderedPreview,
      releasedOn: getTodayIso(),
      releasedBy: stamp,
      requiresAcceptance: requiresAcc,
    };
    updateBundle((prev) => ({
      ...prev,
      letterReleases: [created, ...prev.letterReleases],
    }));
    logAudit(stamp, `Issued Core Team ${baseTitle} (#${nextOcc} v1) to ${activeMember.fullName}`);
    toast('Issued to Core Team ESS', `${baseTitle}${nextOcc > 1 ? ` (#${nextOcc})` : ''} is now live in Core Team ESS.`);
  };

  const createCustomLetter = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can create custom Core Team letters.', 'warning');
      return;
    }
    if (!customForm.title.trim() || !customForm.body.trim()) return;
    const item: CoreCustomLetterTemplate = {
      id: `ccst-${Date.now()}`,
      code: customForm.code.trim().toUpperCase() || 'CORE-CST',
      title: customForm.title.trim(),
      subtitle: customForm.subtitle.trim() || 'Core Team Consent Letter',
      body: customForm.body,
      requiresAcceptance: customForm.requiresAcceptance,
      createdOn: getTodayIso(),
    };
    updateBundle((prev) => ({
      ...prev,
      coreCustomLetters: [item, ...prev.coreCustomLetters],
    }));
    setSelectedKey(`custom:${item.id}`);
    setCustomModalOpen(false);
    setCustomForm((p) => ({ ...p, title: '' }));
    toast('Custom Letter Created', `"${item.title}" added to Core Team Letter Studio.`);
  };

  if (!activeMember) {
    return (
      <div className={`rounded-2xl border p-10 text-center text-xs ${card} ${muted}`}>
        Onboard a Core Team member first to use Letter Studio, Document Vault, and Joining Kit.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!canApprove && (
        <div
          className={`rounded-xl border px-3 py-2 text-[11px] flex items-center gap-2 ${
            dark
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-amber-50 border-amber-300 text-amber-800'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Issuing letters, saving Core templates, verifying/rejecting Vault documents, and triggering Absconding SCN require <strong>Super Admin</strong> or <strong>HR Head</strong>.
          </span>
        </div>
      )}

      {/* Exact Associate 360° Studio Header Banner + SearchableSelect (1:1 Parity) */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div>
          <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" /> Apxio Core Team HR Letter, Joining Kit &amp; Document Vault Studio
          </div>
          <p className={`text-xs ${muted}`}>
            Select any Pre-Joining or Confirmed Core Team member to manage Letters, 5-Form Joining Kit &amp; KYC Document Vault
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className={`inline-flex rounded-xl border p-1 text-xs ${bdr}`}>
            <button
              type="button"
              onClick={() => setSubTab('studio')}
              className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                subTab !== 'vault' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              Letters &amp; Joining Kit
            </button>
            <button
              type="button"
              onClick={() => setSubTab('vault')}
              className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                subTab === 'vault' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              Document Vault (KYC)
            </button>
          </div>
        <SearchableSelect
          ariaLabel="Search Core Team Member for Letter Studio"
          value={activeMember.id}
          onChange={setSelectedStaffId}
          dark={dark}
          searchPlaceholder="Search APX ID, Name, Mobile, AppRef or Dept..."
          className="w-full sm:w-80"
          options={staff.map((s) => ({
            value: s.id,
            label: `${s.fullName} (${s.empCode || s.applicationRef || 'Pre-Join'})`,
            sublabel: `${s.department || 'Core'} • ${s.mobileNumber ? `+91 ${s.mobileNumber}` : s.state}`,
            badge: s.status,
          }))}
        />
        </div>
      </div>

      {/* Pending Core Team Letter Discrepancy / Action Queue (Exact Associate 360° Parity) */}
      {(() => {
        const flagged = letterReleases.filter(
          (r) => r.status === 'Discrepancy Flagged' || r.status === 'Rejected'
        );
        if (flagged.length === 0) return null;
        return (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-2 text-xs">
            <div className="font-extrabold text-amber-300 flex flex-wrap items-center justify-between gap-2">
              <span>Pending Core Team Letter Discrepancy Queue ({flagged.length})</span>
              <span className={`font-normal text-[10px] ${muted}`}>Click Review to open in studio &amp; re-issue updated version to Core Team ESS</span>
            </div>
            <div className="space-y-1.5">
              {flagged.map((wf) => (
                <div key={wf.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${card}`}>
                  <div className="min-w-0">
                    <span className="font-bold">{wf.staffName}</span>{' '}
                    <span className="font-mono text-[10px] text-indigo-400">({wf.empCode})</span>{' '}
                    <span className="font-semibold text-cyan-300">• {wf.title}</span>{' '}
                    <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[9px] font-bold text-rose-300">{wf.status} (v{wf.version})</span>
                    {wf.associateNote && <div className={`text-[10px] mt-0.5 ${muted}`}>Employee note: {wf.associateNote}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStaffId(wf.staffId);
                      setSelectedKey(wf.letterKey);
                      setSubTab('letters');
                      setViewMode('preview');
                    }}
                    className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    Review &amp; Re-Issue
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
      {/* ====================================================================
          DEFAULT OVERVIEW: ASSOCIATE 360°-STYLE 2-COLUMN STUDIO
          Left: 5-Form Compliance Joining Kit | Right: HR Letter Card Grid
         ==================================================================== */}
      {subTab === 'studio' && (() => {
        const collectedCount = JOINING_KIT_META.filter(
          (item) => activeMember.joiningKitCollected[item.key as JoiningKitDocKey]
        ).length;
        const empClient = buildInternalEmployerClient(agencyProfile);
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* TOP FULL-WIDTH STRIP: 5-Form Compliance Joining Kit (eliminates blank void below Statutory Forms) */}
            <div className="lg:col-span-12">
              <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-inherit">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-xs font-extrabold text-cyan-400">5-Form Compliance Joining Kit</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openBrandedPrintWindow(
                        buildFullJoiningKitBundleHtml({
                          associate: activeMember,
                          clients: [empClient],
                          agency: agencyProfile,
                          getClickwrap: (k) => getCoreClickwrapSig(activeMember.id, 'joiningKit', k),
                        })
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Full Kit (Print / PDF)
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                  {JOINING_KIT_META.map((item) => {
                    const key = item.key as JoiningKitDocKey;
                    const collected = Boolean(activeMember.joiningKitCollected[key]);
                    const sig = getCoreClickwrapSig(activeMember.id, 'joiningKit', key);
                    return (
                      <div
                        key={key}
                        className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                          collected
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : dark
                            ? 'border-slate-800 bg-slate-950/50'
                            : 'border-slate-200 bg-slate-50/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            updateBundle((prev) => ({
                              ...prev,
                              staff: prev.staff.map((s) =>
                                s.id === activeMember.id
                                  ? {
                                      ...s,
                                      joiningKitCollected: {
                                        ...s.joiningKitCollected,
                                        [key]: !collected,
                                      },
                                    }
                                  : s
                              ),
                            }))
                          }
                          className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            readOnly
                            checked={collected}
                            className="mt-0.5 h-3.5 w-3.5 accent-emerald-500 rounded shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold flex flex-wrap items-center gap-1.5">
                              <span className="truncate">{item.title}</span>
                              {sig && sig.status === 'Discrepancy Flagged' && (
                                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                                  Error Flagged
                                </span>
                              )}
                              {sig && sig.status === 'Re-Sign Requested' && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                  Re-Sign Pending
                                </span>
                              )}
                              {sig &&
                                sig.status !== 'Discrepancy Flagged' &&
                                sig.status !== 'Re-Sign Requested' && (
                                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                                    e-Signed v{sig.version ?? 1}
                                  </span>
                                )}
                            </div>
                            <div className={`text-[10px] truncate ${muted}`}>{item.subtitle}</div>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {canApprove && sig && sig.status !== 'Re-Sign Requested' && (
                            <button
                              type="button"
                              onClick={() =>
                                setCoreReSignModal({
                                  docKey: key,
                                  docTitle: item.title,
                                  reason: sig.discrepancyNote ? `Corrected: ${sig.discrepancyNote}` : '',
                                })
                              }
                              title="Unlock a fresh one-time e-Sign for Core Team member"
                              className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                            >
                              Request Re-Sign
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSubTab('kit')}
                            className="rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            title="Print Official PDF Form"
                            onClick={() =>
                              void openOfficialJoiningKitPdf({
                                docKey: key,
                                associate: activeMember,
                                clients: [empClient],
                                agency: agencyProfile,
                                clickwrap: sig,
                              })
                            }
                            className={`rounded-lg border p-1.5 cursor-pointer ${bdr} hover:border-indigo-500/40`}
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className={`text-[10px] pt-1 flex items-center justify-between ${muted}`}>
                  <span>{collectedCount}/{JOINING_KIT_META.length} Statutory Forms Collected</span>
                  <button
                    type="button"
                    onClick={() => setSubTab('vault')}
                    className="text-indigo-400 hover:underline font-bold cursor-pointer"
                  >
                    Open Document Vault →
                  </button>
                </div>
              </div>

            </div>

            {/* BOTTOM-LEFT: Custom / Other Consent Letters (Associate 360° Studio Parity) */}
            <div className="lg:col-span-4 space-y-4">
              <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-xs text-cyan-400">
                      Custom / Other Consent Letters ({coreCustomLetters.length})
                    </div>
                    <div className={`text-[11px] ${muted}`}>
                      Create or upload reusable Word (.docx) / text formats (e.g., Salary Revision Consent, Shift Change, Asset Custody) — auto-syncs Core Team data &amp; e-Sign consent
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canApprove}
                    onClick={() => setCustomModalOpen(true)}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white shadow ${
                      canApprove
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 cursor-pointer'
                        : 'bg-slate-700 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    + New / Upload Custom Letter
                  </button>
                </div>

                {coreCustomLetters.length === 0 ? (
                  <div className={`rounded-xl border border-dashed px-3.5 py-3 text-[11px] ${bdr} ${muted}`}>
                    No custom consent letter templates saved yet. Click <strong>&ldquo;+ New / Upload Custom Letter&rdquo;</strong> to upload a Word (.docx) or text format like <em>Salary Revision Consent Letter</em> with auto-synced <code>{'{{MERGE_TOKENS}}'}</code>.
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {coreCustomLetters.map((cst) => {
                      const cKey: AnyLetterKey = `custom:${cst.id}`;
                      const rels = letterReleases.filter(
                        (r) => r.staffId === activeMember.id && r.letterKey === cKey
                      );
                      const latest = rels.sort((a, b) => b.version - a.version)[0];
                      return (
                        <div key={cst.id} className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                          <div className="font-bold flex flex-wrap items-center justify-between gap-1">
                            <span>{cst.title}</span>
                            <div className="flex flex-wrap gap-1">
                              {cst.requiresAcceptance && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                  Consent / e-Sign
                                </span>
                              )}
                              {latest ? (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                                  Issued {rels.length}× • {latest.status}
                                </span>
                              ) : (
                                <span className="rounded bg-slate-500/20 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                                  Reusable Template
                                </span>
                              )}
                            </div>
                          </div>
                          <div className={`text-[10px] ${muted}`}>
                            {cst.subtitle} • Code: {cst.code} • Created {cst.createdOn}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedKey(cKey);
                                setViewMode('preview');
                                setSubTab('letters');
                              }}
                              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Preview / Issue
                            </button>
                            {canApprove && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateBundle((prev) => ({
                                    ...prev,
                                    coreCustomLetters: prev.coreCustomLetters.filter((x) => x.id !== cst.id),
                                  }));
                                  toast('Custom Template Removed', `Deleted "${cst.title}".`, 'warning');
                                }}
                                className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[11px] font-bold text-rose-400 cursor-pointer"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* BOTTOM-RIGHT: Official HR Letter Lifecycle Suite (2-col card grid) */}
            <div className={`lg:col-span-8 rounded-2xl border p-4 space-y-3 ${card}`}>
              <div className="pb-2 border-b border-inherit">
                <h3 className="text-xs font-extrabold text-amber-400">
                  Official HR Letter Lifecycle Suite ({CORE_LETTER_META.length} Templates • Rich Formatting + Full CTC + Signature &amp; Seal)
                </h3>
                <p className={`text-[10px] mt-0.5 ${muted}`}>
                  Offer uses Application Ref ({activeMember.applicationRef || activeMember.empCode}) • Post-joining letters unlock on Day-1 Core ID • Click <strong className="text-indigo-300">Preview / Edit</strong> to open the Branded A4 Letter Viewer
                </p>
              </div>

              <div className="space-y-4">
                {(
                  [
                    ['1. Joining & Onboarding', ['offer', 'appointment']],
                    ['2. Growth, Tenure & Mobility', ['extension', 'appraisal', 'transfer']],
                    ['3. Disciplinary & Exit', ['warning', 'showCause', 'secondShowCause', 'termination', 'terminationForCause', 'relieving', 'verificationNoc']],
                  ] as const
                ).map(([groupTitle, groupKeys]) => {
                  const groupItems = CORE_LETTER_META.filter((m) => (groupKeys as readonly string[]).includes(m.key));
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={groupTitle} className="space-y-2">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-400">
                        {groupTitle}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {groupItems.map((meta) => {
                  const locked = meta.idPolicy === 'associate' && isPreJoining;
                  const latestRel = letterReleases
                    .filter((r) => r.staffId === activeMember.id && r.letterKey === meta.key)
                    .sort((a, b) => b.version - a.version)[0];
                  return (
                    <div
                      key={meta.key}
                      className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${
                        locked
                          ? 'opacity-60 ' + (dark ? 'border-slate-800/80 bg-slate-950/40' : 'border-slate-200 bg-slate-50')
                          : dark
                          ? 'border-slate-800 bg-slate-950/55 hover:border-indigo-500/40'
                          : 'border-slate-200 bg-white hover:border-indigo-400/60'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs font-extrabold leading-snug">{meta.title}</div>
                          <div className="flex flex-wrap justify-end gap-1 shrink-0">
                            {latestRel ? (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  latestRel.status === 'Accepted'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-indigo-500/20 text-indigo-300'
                                }`}
                              >
                                {latestRel.status} v{latestRel.version}
                              </span>
                            ) : (
                              <span className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${dark ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'}`}>
                                Hidden in ESS
                              </span>
                            )}
                            {locked && (
                              <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/15 text-amber-300">
                                Needs Day-1 ID
                              </span>
                            )}
                          </div>
                        </div>
                        <p className={`text-[10px] leading-relaxed line-clamp-2 ${muted}`}>
                          {meta.subtitle}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedKey(meta.key);
                            setViewMode('preview');
                            setSubTab('letters');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> Preview / Edit
                        </button>
                        {!locked && canApprove && (
                          <button
                            type="button"
                            onClick={() => issueCardLetterOneClick(meta.key, 'issue_or_reissue')}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer ${
                              meta.key === 'offer' && isPreJoining
                                ? 'bg-indigo-600 hover:bg-indigo-500'
                                : 'bg-emerald-600 hover:bg-emerald-500'
                            }`}
                          >
                            <Send className="w-3 h-3" />
                            {latestRel
                              ? meta.repeatable
                                ? `Revise #${latestRel.occurrenceNo} (v${latestRel.version + 1})`
                                : `Re-issue v${latestRel.version + 1}`
                              : 'Issue to ESS'}
                          </button>
                        )}
                        {!locked && canApprove && latestRel && meta.repeatable && (
                          <button
                            type="button"
                            onClick={() => issueCardLetterOneClick(meta.key, 'new_occurrence')}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-600/80 hover:bg-amber-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <Plus className="w-3 h-3" /> New #{latestRel.occurrenceNo + 1}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => {
                            setSelectedKey(meta.key);
                            printBranded(latestRel);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                            locked
                              ? 'opacity-40 cursor-not-allowed ' + bdr
                              : `${bdr} hover:border-emerald-500/40 cursor-pointer`
                          }`}
                        >
                          <Printer className="w-3 h-3" /> Print
                        </button>
                      </div>
                    </div>
                  );
                })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          SUB-TAB 1: CORE TEAM LETTER STUDIO (SAME FORMAT & RULES AS ASSOCIATE)
         ==================================================================== */}
      {subTab === 'letters' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setSubTab('studio')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${bdr} hover:border-indigo-500/40`}
          >
            ← Back to HR Letter &amp; Kit Studio
          </button>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Rail: 12 Core Templates + Custom Consent Letters */}
          <div className={`lg:col-span-4 rounded-2xl border p-3.5 space-y-2.5 ${card}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-indigo-400 flex items-center gap-1.5">
                <FileText className="w-4 h-4" /> Core Letter Templates
              </div>
              <button
                type="button"
                disabled={!canApprove}
                onClick={() => setCustomModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Custom
              </button>
            </div>

            {isPreJoining && (
              <div className="rounded-lg border border-violet-500/35 bg-violet-500/10 p-2 text-[10px] text-violet-300">
                <strong>Pre-Joining Rule:</strong> Only Conditional Offer Letter is eligible prior to Day-1 joining.
              </div>
            )}

            <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-0.5">
              {CORE_LETTER_META.map((m) => {
                const lockedPreJoin = isPreJoining && m.key !== 'offer';
                const active = selectedKey === m.key;
                const rels = letterReleases.filter(
                  (r) => r.staffId === activeMember.id && r.letterKey === m.key
                );
                const latest = rels.sort((a, b) => b.occurrenceNo - a.occurrenceNo || b.version - a.version)[0];
                return (
                  <button
                    key={m.key}
                    type="button"
                    disabled={lockedPreJoin}
                    onClick={() => setSelectedKey(m.key)}
                    className={`w-full text-left rounded-xl border p-2.5 transition text-xs ${
                      lockedPreJoin
                        ? 'opacity-40 cursor-not-allowed border-transparent'
                        : active
                        ? 'border-indigo-500 bg-indigo-500/15 cursor-pointer'
                        : `${bdr} hover:border-indigo-500/40 cursor-pointer`
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold truncate">{m.title}</span>
                      <span className="font-mono text-[9px] text-indigo-400 shrink-0">{m.code}</span>
                    </div>
                    <div className="flex items-center justify-between gap-1 mt-1">
                      <span className={`text-[10px] truncate ${muted}`}>
                        {m.repeatable ? 'Repeatable' : 'Single-Issue'}
                      </span>
                      {latest ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold shrink-0 ${
                            latest.status === 'Accepted'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : latest.status === 'Discrepancy Flagged' || latest.status === 'Rejected'
                              ? 'bg-rose-500/15 text-rose-400'
                              : latest.status === 'Updated - Action Required'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-cyan-500/15 text-cyan-300'
                          }`}
                        >
                          {rels.length > 1 ? `#${latest.occurrenceNo} • ` : ''}v{latest.version} {latest.status}
                        </span>
                      ) : (
                        <span className={`text-[9px] ${muted}`}>Not Issued</span>
                      )}
                    </div>
                  </button>
                );
              })}

              {coreCustomLetters.length > 0 && (
                <div className="pt-2 border-t border-inherit space-y-1.5">
                  <div className={`text-[10px] font-bold uppercase ${muted}`}>Custom Core Consent Letters</div>
                  {coreCustomLetters.map((cst) => {
                    const key: AnyLetterKey = `custom:${cst.id}`;
                    const active = selectedKey === key;
                    return (
                      <button
                        key={cst.id}
                        type="button"
                        disabled={isPreJoining}
                        onClick={() => setSelectedKey(key)}
                        className={`w-full text-left rounded-xl border p-2.5 text-xs ${
                          isPreJoining
                            ? 'opacity-40 cursor-not-allowed'
                            : active
                            ? 'border-fuchsia-500 bg-fuchsia-500/15 cursor-pointer'
                            : `${bdr} hover:border-fuchsia-500/40 cursor-pointer`
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold truncate">{cst.title}</span>
                          <span className="font-mono text-[9px] text-fuchsia-400">{cst.code}</span>
                        </div>
                        <div className={`text-[10px] truncate ${muted}`}>{cst.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Studio Canvas: Live Preview / Template Editor + Issue & Workflow History */}
          <div className={`lg:col-span-8 rounded-2xl border p-4 space-y-3.5 ${card}`}>
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-inherit pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold">
                    {currentCustomTemplate?.title || currentStdMeta?.title || 'Core Team Letter'}
                  </h3>
                  <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                    {currentCustomTemplate?.code || currentStdMeta?.code}
                  </span>
                </div>
                <div className={`text-[11px] mt-0.5 ${muted}`}>
                  {currentCustomTemplate?.subtitle || currentStdMeta?.subtitle}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className={`inline-flex rounded-xl border p-0.5 ${bdr}`}>
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                      viewMode === 'preview' ? 'bg-indigo-600 text-white' : muted
                    }`}
                  >
                    <Eye className="w-3 h-3" /> Live Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('edit')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                      viewMode === 'edit' ? 'bg-indigo-600 text-white' : muted
                    }`}
                  >
                    <Pencil className="w-3 h-3" /> Edit Template
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => printBranded()}
                  className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Official PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadFile(`Apxio_Core_${selectedKey}_${activeMember.empCode || 'DRAFT'}.txt`, renderedPreview, 'text/plain');
                    toast('Document Downloaded', `Saved letter copy for ${activeMember.fullName}.`);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> .txt
                </button>
              </div>
            </div>

            {viewMode === 'edit' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <div className="flex flex-wrap gap-1">
                    {([
                      ['**B**', '**Bold sentence**'],
                      ['*I*', '*Italic text*'],
                      ['__U__', '__Underlined__'],
                      ['> Callout', '\n> **Note:** Key policy / consent highlight'],
                      ['| Table |', '\n| Field | Particulars |\n| Detail | Value |'],
                      ['+ CTC Table', '\n{{SALARY_TABLE}}'],
                    ] as const).map(([lbl, snip]) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setEditorText((p) => `${p}${snip}`)}
                        className={`rounded-lg border px-2 py-1 font-bold cursor-pointer hover:border-indigo-500 ${bdr}`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const tok = e.target.value;
                      if (!tok) return;
                      setEditorText((p) => `${p} ${tok}`);
                      e.target.value = '';
                    }}
                    className={`rounded-lg border px-2 py-1 text-[10px] ${inp}`}
                  >
                    <option value="">+ Insert Merge Field...</option>
                    {LETTER_MERGE_TOKENS.map((t) => (
                      <option key={t.token} value={t.token}>
                        {t.group}: {t.label} ({t.token})
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={16}
                  value={editorText}
                  onChange={(e) => setEditorText(e.target.value)}
                  className={`w-full rounded-xl border p-3 font-mono text-xs leading-relaxed outline-none ${inp}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {!isCustomKey(selectedKey) ? (
                    <button
                      type="button"
                      onClick={resetTemplate}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset to Default Core Template
                    </button>
                  ) : <span />}
                  <button
                    type="button"
                    disabled={!canApprove}
                    onClick={saveTemplateEdits}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Core Template
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* One-Click Legal Clause Chips + Custom Addendum (Associate 360° Parity) */}
                <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] font-bold mr-1 ${muted}`}>One-Click Clauses:</span>
                    {CORE_CLAUSE_CHIPS.map((chip) => {
                      const active = selectedClauses.includes(chip.id);
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() =>
                            setSelectedClauses((prev) =>
                              active ? prev.filter((id) => id !== chip.id) : [...prev, chip.id]
                            )
                          }
                          className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                            active ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted} hover:border-indigo-500`
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    value={customClauseNote}
                    onChange={(e) => setCustomClauseNote(e.target.value)}
                    placeholder="Optional custom special note / addendum clause (live-appended to PDF)..."
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-[11px] ${inp}`}
                  />
                </div>

                <div className="rounded-xl border border-slate-700/60 bg-white overflow-hidden shadow-inner">
                  <iframe
                    title={`Final PDF Preview — ${currentCustomTemplate?.title || currentStdMeta?.title || 'Core Team Letter'}`}
                    sandbox="allow-same-origin"
                    srcDoc={buildBrandedLetterHtml({
                      letterKey: selectedKey,
                      renderedText: latestRelease?.issuedText || renderedPreview,
                      associate: activeMember,
                      cycle: latestRelease?.cycle ?? activeCycle,
                      agency: agencyProfile,
                      minWagesTable: minWagesConfig.table,
                      customTitle: latestRelease?.title ?? (currentCustomTemplate?.title || currentStdMeta?.title || 'Core Team Letter'),
                      customSubtitle: latestRelease?.customSubtitle ?? (currentCustomTemplate?.subtitle || currentStdMeta?.subtitle),
                      customCode: latestRelease?.customCode ?? (currentCustomTemplate?.code || currentStdMeta?.code),
                      requiresAcceptance: latestRelease
                        ? latestRelease.requiresAcceptance
                        : Boolean(currentCustomTemplate?.requiresAcceptance ?? currentStdMeta?.requiresAcceptanceBlock),
                      ...(latestRelease?.signedAtIso && latestRelease?.auditHash
                        ? {
                            clickwrap: {
                              id: latestRelease.id,
                              associateId: activeMember.id,
                              empCodeOrRef: activeMember.empCode,
                              signerName: latestRelease.signerName || activeMember.fullName,
                              docKind: 'letter',
                              docKey: `${latestRelease.letterKey}#${latestRelease.occurrenceNo}`,
                              docTitle: latestRelease.title,
                              signedAtIso: latestRelease.signedAtIso,
                              auditHash: latestRelease.auditHash,
                            },
                          }
                        : {}),
                    })}
                    className="w-full h-[64vh] bg-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className={`text-[11px] ${muted}`}>
                    {latestRelease
                      ? `Latest: #${latestRelease.occurrenceNo} • v${latestRelease.version} (${latestRelease.status})`
                      : 'Not yet issued to Core Team ESS.'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!canApprove}
                      onClick={() => issueLetterToEss('issue_or_reissue')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {latestRelease
                        ? `Re-Issue v${latestRelease.version + 1} (Action Required)`
                        : 'Issue to Core Team ESS'}
                    </button>
                    {latestRelease && isCoreRepeatableLetter(selectedKey) && (
                      <button
                        type="button"
                        disabled={!canApprove}
                        onClick={() => issueLetterToEss('new_occurrence')}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Issue #{latestRelease.occurrenceNo + 1}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Issued Workflow Trail for Selected Letter */}
            {memberReleasesForKey.length > 0 && (
              <div className={`rounded-xl border p-3 space-y-2 text-xs ${bdr}`}>
                <div className="font-extrabold text-[11px] text-cyan-400">
                  Issued Workflow History ({memberReleasesForKey.length})
                </div>
                {memberReleasesForKey.map((rel) => (
                  <div
                    key={rel.id}
                    className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
                  >
                    <div>
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        <span>
                          {rel.title} {rel.occurrenceNo > 1 ? `— #${rel.occurrenceNo}` : ''} (v{rel.version})
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            rel.status === 'Accepted'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : rel.status === 'Discrepancy Flagged' || rel.status === 'Rejected'
                              ? 'bg-rose-500/15 text-rose-400'
                              : rel.status === 'Updated - Action Required'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-cyan-500/15 text-cyan-300'
                          }`}
                        >
                          {rel.status}
                        </span>
                      </div>
                      <div className={`text-[10px] ${muted}`}>
                        Issued {rel.releasedOn} by {rel.releasedBy}
                        {rel.signedAtIso ? ` • e-Signed (${rel.auditHash})` : ''}
                      </div>
                      {rel.associateNote && (
                        <div className="text-[10px] text-rose-300 mt-0.5">
                          Employee Response: {rel.associateNote}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => printBranded(rel)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                    >
                      <Printer className="w-3 h-3" /> Print Copy
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 2: DOCUMENT VAULT (EXACT ASSOCIATE VAULT RULES)
         ==================================================================== */}
      {subTab === 'vault' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setSubTab('studio')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${bdr} hover:border-indigo-500/40`}
          >
            ← Back to HR Letter &amp; Kit Studio
          </button>
          <DocumentVaultPanel
          dark={dark}
          member={activeMember}
          mode="admin"
          canApprove={canApprove}
          onSyncDocFlag={(key, checked) =>
            updateBundle((prev) => ({
              ...prev,
              staff: prev.staff.map((s) =>
                s.id === activeMember.id ? { ...s, docs: { ...s.docs, [key]: checked } } : s
              ),
            }))
          }
          scopeLabel="Core Team"
          linkedModule="coreTeam"
          clientLabel="Apxio Internal"
          />
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 3: STATUTORY JOINING KIT & ABSCONDING 3-7-9
         ==================================================================== */}
      {subTab === 'kit' && (() => {
        const collectedCount = JOINING_KIT_META.filter(
          (item) => activeMember.joiningKitCollected[item.key as JoiningKitDocKey]
        ).length;

        const toggleJoiningKitItem = (docKey: JoiningKitDocKey, title: string): void => {
          if (!canApprove) {
            toast('Approval Restricted', 'Only Super Admin or HR Head can update Core Team Joining Kit checklist.', 'warning');
            return;
          }
          const nextVal = !activeMember.joiningKitCollected[docKey];
          updateBundle((prev) => ({
            ...prev,
            staff: prev.staff.map((s) =>
              s.id === activeMember.id
                ? {
                    ...s,
                    joiningKitCollected: {
                      ...s.joiningKitCollected,
                      [docKey]: nextVal,
                    },
                  }
                : s
            ),
          }));
          logAudit(
            `${activeUser.fullName} (${activeUser.role})`,
            `Marked Core Team Joining Kit "${title}" as ${nextVal ? 'Collected' : 'Pending'} for ${activeMember.fullName}`
          );
        };

        const markAllJoiningKit = (checked: boolean): void => {
          if (!canApprove) {
            toast('Approval Restricted', 'Only Super Admin or HR Head can bulk-update Joining Kit checklist.', 'warning');
            return;
          }
          updateBundle((prev) => ({
            ...prev,
            staff: prev.staff.map((s) =>
              s.id === activeMember.id
                ? {
                    ...s,
                    joiningKitCollected: {
                      form2: checked,
                      form11: checked,
                      formF: checked,
                      esicForm1: checked,
                      ndaBgv: checked,
                    },
                  }
                : s
            ),
          }));
          logAudit(
            `${activeUser.fullName} (${activeUser.role})`,
            `Marked all 5 Joining Kit forms ${checked ? 'Collected' : 'Pending'} for ${activeMember.fullName}`
          );
          toast(
            checked ? 'Joining Kit Complete (5/5)' : 'Joining Kit Reset',
            `${activeMember.fullName} updated.`
          );
        };

        return (
        <div className="max-w-3xl">
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4 text-emerald-400" /> Statutory Joining Kit &amp; Checklist ({collectedCount}/{JOINING_KIT_META.length} Collected)
                </h4>
                <div className={`text-[10px] mt-0.5 ${muted}`}>
                  Tick each form once signed &amp; collected, or print official pre-filled PDFs
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canApprove}
                  onClick={() => markAllJoiningKit(collectedCount < JOINING_KIT_META.length)}
                  className="rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 px-2.5 py-1.5 text-[10px] font-bold text-emerald-400 cursor-pointer"
                >
                  {collectedCount < JOINING_KIT_META.length ? 'Mark All Collected' : 'Reset All'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openBrandedPrintWindow(
                      buildFullJoiningKitBundleHtml({
                        associate: activeMember,
                        clients: [internalClient],
                        agency: agencyProfile,
                      })
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Full Bundle PDF
                </button>
              </div>
            </div>
            <div className="space-y-2 text-xs">
              {JOINING_KIT_META.map((item) => {
                const k = item.key as JoiningKitDocKey;
                const done = Boolean(activeMember.joiningKitCollected[k]);
                return (
                  <div
                    key={item.key}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                      done ? 'border-emerald-500/40 bg-emerald-500/5' : bdr
                    }`}
                  >
                    <label className={`flex items-start gap-2.5 min-w-0 flex-1 ${canApprove ? 'cursor-pointer' : ''}`}>
                      <input
                        type="checkbox"
                        disabled={!canApprove}
                        checked={done}
                        onChange={() => toggleJoiningKitItem(k, item.title)}
                        className="mt-0.5 cursor-pointer disabled:opacity-50"
                      />
                      <div className="min-w-0">
                        <div className="font-bold flex flex-wrap items-center gap-1.5">
                          <span>{item.title}</span>
                          {done ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Collected
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                              Pending
                            </span>
                          )}
                        </div>
                        <div className={`text-[10px] ${muted}`}>{item.subtitle}</div>
                      </div>
                    </label>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canApprove && (done || Boolean(getCoreClickwrapSig(activeMember.id, 'joiningKit', k))) && (
                        <button
                          type="button"
                          onClick={() =>
                            setCoreReSignModal({ docKey: k, docTitle: item.title, reason: '' })
                          }
                          title="Archive v1 & unlock fresh v2 e-Sign when Bank, Nominee, Name, Mobile or Address changes"
                          className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                        >
                          Request Re-Sign
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void openOfficialJoiningKitPdf({
                            docKey: k,
                            associate: activeMember,
                            clients: [internalClient],
                            agency: agencyProfile,
                          })
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                      >
                        Form PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
        );
      })()}

      {/* Create Custom Core Consent Letter Modal */}
      {customModalOpen && (
        <Modal
          title="New Custom Core Team Consent Letter"
          subtitle="Reusable custom template isolated inside Core Team Letter Studio"
          onClose={() => setCustomModalOpen(false)}
          dark={dark}
          maxW="max-w-xl"
        >
          <form onSubmit={createCustomLetter} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Letter Title *</label>
                <input
                  required
                  value={customForm.title}
                  onChange={(e) => setCustomForm({ ...customForm, title: e.target.value })}
                  placeholder="e.g. Laptop Asset Custody & IT Security Consent"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Short Code</label>
                <input
                  value={customForm.code}
                  onChange={(e) => setCustomForm({ ...customForm, code: e.target.value.toUpperCase() })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono uppercase ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Subtitle</label>
              <input
                value={customForm.subtitle}
                onChange={(e) => setCustomForm({ ...customForm, subtitle: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className={`text-[10px] font-bold ${muted}`}>Letter Body * (or Upload .docx / .txt / .md)</label>
              <label className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer">
                <Upload className="w-3 h-3" /> Upload .docx / .txt
                <input
                  type="file"
                  accept=".docx,.txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void extractLetterTemplateFromFile(file)
                      .then((parsed) => {
                        const inferred = customForm.title.trim() || file.name.replace(/\.(docx|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim();
                        setCustomForm((p) => ({ ...p, title: inferred, body: parsed }));
                        toast('Format Imported', `Loaded "${file.name}" with formatting preserved.`);
                      })
                      .catch((err) => toast('Upload Failed', err instanceof Error ? err.message : 'Could not parse file.', 'warning'));
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <div>
              <textarea
                required
                rows={8}
                value={customForm.body}
                onChange={(e) => setCustomForm({ ...customForm, body: e.target.value })}
                className={`w-full rounded-xl border p-2.5 font-mono text-xs ${inp}`}
              />
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={customForm.requiresAcceptance}
                onChange={(e) => setCustomForm({ ...customForm, requiresAcceptance: e.target.checked })}
              />
              <span className="inline-flex items-center gap-1 font-bold">
                <Lock className="w-3 h-3 text-emerald-400" /> Require Core Team ESS Clickwrap e-Sign
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Create Custom Template
              </button>
            </div>
          </form>
        </Modal>
      )}

      {coreReSignModal && activeMember && (
        <Modal
          title={`Request Fresh e-Sign — ${coreReSignModal.docTitle}`}
          subtitle={`${activeMember.fullName} (${activeMember.empCode}) • Archives v1 for audit review & unlocks v2`}
          onClose={() => setCoreReSignModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!coreReSignModal.reason.trim()) return;
              requestCoreReSign({
                associateId: activeMember.id,
                empCodeOrRef: activeMember.empCode || activeMember.applicationRef || 'CORE',
                signerName: activeMember.fullName,
                docKind: 'joiningKit',
                docKey: coreReSignModal.docKey,
                docTitle: coreReSignModal.docTitle,
                reason: coreReSignModal.reason,
                requestedBy: activeUser.fullName,
              });
              updateBundle((prev) => ({
                ...prev,
                staff: prev.staff.map((m) =>
                  m.id === activeMember.id
                    ? {
                        ...m,
                        joiningKitCollected: {
                          ...m.joiningKitCollected,
                          [coreReSignModal.docKey]: false,
                        },
                      }
                    : m
                ),
              }));
              logAudit(
                activeUser.fullName,
                `Requested Core Team Re-Sign (v1 archived -> v2 unlocked) on ${coreReSignModal.docTitle} for ${activeMember.fullName}: ${coreReSignModal.reason.trim()}`
              );
              toast('Re-Sign Unlocked (v2)', `v1 archived for review; ${activeMember.fullName} can now submit v2.`);
              setCoreReSignModal(null);
            }}
            className="space-y-3 text-xs"
          >
            <div className="space-y-1.5">
              <div className={`text-[10px] font-bold ${muted}`}>Quick Trigger Reason (Archives v1 → Unlocks v2):</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Bank Details Changed',
                  'Nominee Details Changed',
                  'Name as per Aadhaar Changed',
                  'Mobile Number Changed',
                  'Residential Address Changed',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCoreReSignModal({ ...coreReSignModal, reason: `${preset} — verified & updated in profile` })}
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer hover:border-amber-500/60 ${bdr}`}
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Mandatory Reason *</label>
              <textarea
                required
                rows={3}
                value={coreReSignModal.reason}
                onChange={(e) => setCoreReSignModal({ ...coreReSignModal, reason: e.target.value })}
                placeholder="e.g. Bank Details / Nominee / Name as per Aadhaar / Mobile / Residential Address changed"
                className={`w-full rounded-xl border p-2.5 outline-none ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCoreReSignModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">
                Archive v1 &amp; Unlock v2
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
