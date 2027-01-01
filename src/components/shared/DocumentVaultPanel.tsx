import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Flag,
  Lock,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import type { Associate, DocChecklist, NavSection } from '../../types/hrms.types';
import {
  VAULT_DOC_CATALOG,
  deleteVaultDocument,
  formatFileSize,
  getVaultDocLabel,
  hasVaultFile,
  isOtherDocKey,
  listVaultDocuments,
  makeOtherDocKey,
  openVaultDocumentPreview,
  readVaultRejections,
  saveVaultDocument,
  updateVaultDocumentStatus,
  type VaultDocKey,
  type VaultDocumentMeta,
  type VaultRejectionNotice,
} from '../../services/documentVault';
import { AUX_UPDATED_EVENT } from '../../services/auxiliaryStore';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../ui/Modal';
export interface DocumentVaultPanelProps {
  dark: boolean;
  member: Associate;
  mode: 'admin' | 'ess';
  canApprove?: boolean;
  /** Callback to persist KYC / BGV checklist changes to the appropriate store (Associates or Core Team) */
  onSyncDocFlag: (key: keyof DocChecklist, checked: boolean) => void;
  /** Display label for audit/toast/flag titles (e.g. 'Core Team' or 'Associate') */
  scopeLabel?: string;
  /** Target module for escalation flags */
  linkedModule?: NavSection;
  /** Client / Employer label for escalation flags */
  clientLabel?: string;
}
const KYC_CHECKLIST_ITEMS: Array<{
  key: keyof DocChecklist;
  label: string;
  vaultKey?: VaultDocKey;
}> = [
  { key: 'aadhaar', label: 'Aadhaar Verified', vaultKey: 'aadhaar' },
  { key: 'panCard', label: 'PAN Card Verified', vaultKey: 'panCard' },
  { key: 'cancelledCheque', label: 'Cancelled Cheque / Bank Passbook', vaultKey: 'cancelledCheque' },
  { key: 'educationCert', label: 'Education / Relieving Certificates', vaultKey: 'educationCert' },
  { key: 'bgvCleared', label: 'Background Verification (BGV) Cleared' },
];
export const DocumentVaultPanel: React.FC<DocumentVaultPanelProps> = ({
  dark,
  member,
  mode,
  canApprove = false,
  onSyncDocFlag,
  scopeLabel = 'Core Team',
  linkedModule = 'coreTeam',
  clientLabel = 'Apxio Internal',
}) => {
  const { activeUser, logAudit, raiseFlag, toast } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const isSuperAdmin = activeUser.role === 'Super Admin';
  const [vaultDocs, setVaultDocs] = useState<VaultDocumentMeta[]>([]);
  const [vaultRejections, setVaultRejections] = useState<Record<string, VaultRejectionNotice>>({});
  const [otherDocName, setOtherDocName] = useState('');
  const [confirmDeleteDocKey, setConfirmDeleteDocKey] = useState<VaultDocKey | null>(null);
  const [rejectModal, setRejectModal] = useState<{
    docKey: VaultDocKey;
    label: string;
    reason: string;
  } | null>(null);
  const refreshVault = useCallback((): void => {
    void listVaultDocuments(member.id).then(setVaultDocs);
    setVaultRejections(readVaultRejections(member.id));
  }, [member.id]);
  useEffect(() => {
    refreshVault();
    const onAux = (): void => refreshVault();
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, [refreshVault]);
  const syncKycFlag = (docKey: VaultDocKey, checked: boolean): void => {
    if (
      docKey === 'panCard' ||
      docKey === 'aadhaar' ||
      docKey === 'cancelledCheque' ||
      docKey === 'educationCert'
    ) {
      onSyncDocFlag(docKey, checked);
    }
  };
  const toggleChecklistItem = (key: keyof DocChecklist, label: string): void => {
    if (mode !== 'admin') return;
    if (!canApprove) {
      toast('Approval Restricted', `Only Super Admin or HR Head can update ${scopeLabel} KYC/BGV checklist.`, 'warning');
      return;
    }
    const nextVal = !member.docs[key];
    onSyncDocFlag(key, nextVal);
    logAudit(
      `${activeUser.fullName} (${activeUser.role})`,
      `Marked ${scopeLabel} KYC checklist "${label}" as ${nextVal ? 'Completed' : 'Pending'} for ${member.fullName}`
    );
  };
  const handleUploadDoc = async (
    docKey: VaultDocKey,
    file: File | undefined,
    customTitle?: string
  ): Promise<void> => {
    if (!file) return;
    try {
      const meta = await saveVaultDocument(member.id, docKey, file, customTitle);
      setVaultDocs((prev) => [meta, ...prev.filter((d) => d.docKey !== docKey)]);
      setVaultRejections(readVaultRejections(member.id));
      // Keep KYC verified checkbox FALSE until Super Admin explicitly verifies the document
      syncKycFlag(docKey, false);
      logAudit(
        mode === 'ess' ? `[${scopeLabel} ESS] ${member.fullName}` : activeUser.fullName,
        `Uploaded ${scopeLabel} Vault document (In Review): ${customTitle || docKey} (${file.name})`
      );
      toast('Document Submitted for Review', `${file.name} is In Review until Super Admin verifies.`);
    } catch (err) {
      toast('Upload Failed', err instanceof Error ? err.message : 'Could not store file.', 'warning');
    }
  };
  const handleDeleteDoc = async (docKey: VaultDocKey): Promise<void> => {
    await deleteVaultDocument(member.id, docKey);
    setVaultDocs((prev) => prev.filter((d) => d.docKey !== docKey));
    syncKycFlag(docKey, false);
    logAudit(
      mode === 'ess' ? `[${scopeLabel} ESS] ${member.fullName}` : activeUser.fullName,
      `Deleted ${scopeLabel} Vault document: ${docKey}`
    );
    toast('Document Removed', 'File deleted from Document Vault.', 'warning');
  };
  const handleVerify = async (docKey: VaultDocKey, label: string): Promise<void> => {
    if (!isSuperAdmin) {
      toast('Super Admin Required', `Only Super Admin can mark ${scopeLabel} Vault documents as Verified.`, 'warning');
      return;
    }
    const res = await updateVaultDocumentStatus(member.id, docKey, 'Verified');
    if (!res) {
      toast('Cannot Verify', 'No uploaded file found to verify.', 'warning');
      return;
    }
    syncKycFlag(docKey, true);
    refreshVault();
    logAudit(
      `${activeUser.fullName} (${activeUser.role})`,
      `Verified ${scopeLabel} Vault document "${label}" for ${member.fullName} (${member.empCode})`
    );
    toast('Document Verified & Locked', `${label} verified for ${member.fullName}.`);
  };
  const handleConfirmReject = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!rejectModal) return;
    const existingDoc = vaultDocs.find((d) => d.docKey === rejectModal.docKey);
    const isVerifiedDoc = existingDoc?.status === 'Verified' && hasVaultFile(existingDoc);
    if (isVerifiedDoc && !isSuperAdmin) {
      toast('Super Admin Required', 'Only Super Admin can unlock or reject a Verified post-joining document.', 'warning');
      return;
    }
    if (!canApprove) {
      toast('Approval Restricted', `Only Super Admin or HR Head can reject ${scopeLabel} documents.`, 'warning');
      return;
    }
    const reason =
      rejectModal.reason.trim() || 'Rejected by HR Head / Super Admin — file deleted, please upload a clear copy';
    await updateVaultDocumentStatus(member.id, rejectModal.docKey, 'Rejected', reason, `${activeUser.fullName} (${activeUser.role})`);
    syncKycFlag(rejectModal.docKey, false);
    refreshVault();
    logAudit(
      `${activeUser.fullName} (${activeUser.role})`,
      `Rejected ${scopeLabel} Vault document "${rejectModal.label}" for ${member.fullName} (File deleted: ${reason})`
    );
    toast('Document Rejected & Deleted', `${rejectModal.label} deleted; member prompted to upload a fresh copy.`, 'warning');
    setRejectModal(null);
  };
  const handleFlagVerifiedChange = (label: string, fileName?: string): void => {
    const flg = raiseFlag({
      channel: 'Associate Ticket',
      category: 'Document / KYC Update',
      priority: 'Normal',
      title: `[${scopeLabel}] Document Change Request: ${label} (${member.empCode})`,
      description: `${member.fullName} requested to update verified ${scopeLabel} Vault document "${label}" (${fileName || 'verified file'}). Please review & unlock.`,
      assignedToRole: 'HR Head',
      linkedModule,
      linkedEntityRef: member.empCode || member.id,
      linkedEntityName: member.fullName,
      clientName: clientLabel,
    });
    logAudit(
      `[${scopeLabel} ESS] ${member.fullName}`,
      `Flagged verified Vault document "${label}" for change (${flg.ticketNo})`
    );
    toast('Change Request Raised', `Ticket ${flg.ticketNo} routed to HR Head to unlock "${label}".`);
  };
  const isAdvisorVault = scopeLabel === 'Advisor' || member.employmentClass === 'Consultant';
  const MAX_OTHER_DOCS = 2;
  const advisorCatalog: Array<{
    key: VaultDocKey;
    label: string;
    hint: string;
    mandatory: boolean;
    customTitle?: string;
  }> = [
    { key: 'panCard', label: 'PAN Card', hint: 'Individual / Firm PAN for 194J TDS', mandatory: true },
    { key: 'cancelledCheque', label: 'Bank Proof', hint: 'Cancelled Cheque / Bank Passbook for NEFT payout', mandatory: true },
    {
      key: 'other:advisor_gst_certificate' as VaultDocKey,
      label: 'GST Certificate',
      hint: member.consultantGstRegistered
        ? 'Mandatory — Advisor is GST Registered (+18%)'
        : 'Optional — Required only if GST Registered',
      mandatory: Boolean(member.consultantGstRegistered),
      customTitle: 'GST Certificate',
    },
    {
      key: 'other:advisor_signed_agreement' as VaultDocKey,
      label: 'Signed Consultancy Agreement',
      hint: 'Executed Independent Consultant / Retainer Agreement',
      mandatory: true,
      customTitle: 'Signed Consultancy Agreement',
    },
  ];
  const activeCatalog: Array<{
    key: VaultDocKey;
    label: string;
    hint: string;
    mandatory: boolean;
    customTitle?: string;
  }> = isAdvisorVault
    ? advisorCatalog
    : VAULT_DOC_CATALOG.map((item) => ({
        ...item,
        label:
          item.key === 'aadhaar'
            ? 'Identity Proof'
            : item.key === 'cancelledCheque'
            ? 'Bank Proof'
            : item.label,
      }));
  const activeKeySet = new Set(activeCatalog.map((i) => i.key));
  const standardUploaded = activeCatalog.filter((item) =>
    hasVaultFile(vaultDocs.find((d) => d.docKey === item.key))
  ).length;
  const otherDocs = isAdvisorVault
    ? []
    : vaultDocs.filter((d) => isOtherDocKey(d.docKey) && !activeKeySet.has(d.docKey));
  const otherLimitReached = otherDocs.length >= MAX_OTHER_DOCS;
  const checklistDoneCount = KYC_CHECKLIST_ITEMS.filter((i) => member.docs[i.key]).length;
  return (
    <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
            <Upload className="w-4 h-4" />
            {mode === 'ess'
              ? `My ${scopeLabel} Document Vault (PDF / JPG / PNG • Max 5 MB)`
              : `${scopeLabel} Document Vault — ${member.fullName} (${member.empCode})`}
          </div>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Verified documents lock automatically; rejected documents are deleted with reason for clean re-upload.
          </p>
        </div>
        <span className="rounded-full bg-indigo-500/15 px-3 py-1 font-mono text-[11px] font-bold text-indigo-300">
          {standardUploaded} / {activeCatalog.length} Standard{!isAdvisorVault ? ` • ${otherDocs.length}/${MAX_OTHER_DOCS} Other` : ''}
        </span>
      </div>
      {/* INTEGRATED KYC & BGV CHECKLIST (ASSOCIATES & CORE TEAM) */}
      {!isAdvisorVault && (
      <div className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${bdr} ${dark ? 'bg-slate-950/40' : 'bg-slate-50/70'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold text-emerald-400 flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4" /> KYC &amp; BGV Verification Checklist ({checklistDoneCount}/{KYC_CHECKLIST_ITEMS.length})
          </div>
          <span className={`text-[10px] ${muted}`}>
            Auto-syncs when Aadhaar, PAN, Cancelled Cheque or Education Cert is uploaded, verified, or rejected below
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {KYC_CHECKLIST_ITEMS.map((ci) => {
            const checked = Boolean(member.docs[ci.key]);
            const linkedVault = ci.vaultKey
              ? vaultDocs.find((d) => d.docKey === ci.vaultKey && hasVaultFile(d))
              : undefined;
            const vaultStatus = linkedVault?.status;
            return (
              <label
                key={ci.key}
                className={`rounded-xl border px-2.5 py-2 flex items-start gap-2 transition ${
                  checked
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : bdr
                } ${mode === 'admin' && canApprove ? 'cursor-pointer hover:border-indigo-500/50' : ''}`}
              >
                {mode === 'admin' ? (
                  <input
                    type="checkbox"
                    disabled={!canApprove}
                    checked={checked}
                    onChange={() => toggleChecklistItem(ci.key, ci.label)}
                    className="mt-0.5 cursor-pointer disabled:opacity-50"
                  />
                ) : checked ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <span className={`w-3.5 h-3.5 rounded-full border shrink-0 mt-0.5 ${bdr}`} />
                )}
                <div className="min-w-0">
                  <div className={`text-[11px] font-bold leading-tight ${checked ? 'text-emerald-300' : ''}`}>
                    {ci.label}
                  </div>
                  <div className={`text-[9px] mt-0.5 ${muted}`}>
                    {vaultStatus === 'Verified'
                      ? 'Vault File Verified'
                      : linkedVault
                      ? 'In Review'
                      : ci.key === 'bgvCleared'
                      ? checked
                        ? 'Cleared by HR'
                        : 'Pending BGV'
                      : checked
                      ? 'Checked Manually'
                      : 'Awaiting Upload'}
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      </div>
      )}
      {/* Standard Catalog (Role-Scoped: Associates/Core Team vs. Advisors) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {activeCatalog.map((item) => {
          const existing = vaultDocs.find((d) => d.docKey === item.key);
          const rejNotice = vaultRejections[item.key];
          const hasFile = hasVaultFile(existing);
          const isVerified = existing?.status === 'Verified' && hasFile;
          const isRejected = !hasFile && Boolean(rejNotice);
          return (
            <div key={item.key} className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${bdr}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold flex items-center gap-1.5">
                    <span>{item.label}</span>
                    {item.mandatory && (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                        Required
                      </span>
                    )}
                  </div>
                  <div className={`text-[10px] ${muted}`}>{item.hint}</div>
                </div>
                {isVerified ? (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400 shrink-0">
                    Verified
                  </span>
                ) : isRejected ? (
                  <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300 shrink-0">
                    Rejected • Re-upload
                  </span>
                ) : hasFile ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300 shrink-0">
                    In Review
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400 shrink-0">
                    Pending
                  </span>
                )}
              </div>
              {isRejected && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[10px] text-rose-200">
                  <strong>Rejected by HR (Archived v{rejNotice?.rejectedHistory?.length ?? 1}):</strong>{' '}
                  {rejNotice?.reason || 'Please upload a clear, valid copy.'}
                </div>
              )}
              {hasFile && existing && (
                <div className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 ${bdr}`}>
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] truncate text-cyan-400">{existing.fileName}</div>
                    <div className={`text-[10px] ${muted}`}>
                      {formatFileSize(existing.sizeBytes)} • Uploaded {existing.uploadedAt}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => { logAudit(mode === 'ess' ? `[${scopeLabel} ESS] ${member.fullName}` : activeUser.fullName, `Previewed ${scopeLabel} Vault document: ${item.label}`); void openVaultDocumentPreview(member.id, item.key); }}
                      className="rounded bg-indigo-500/15 hover:bg-indigo-500/25 px-2 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                    >
                      Open
                    </button>
                    {mode === 'admin' && !isVerified && (
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() => void handleVerify(item.key, item.label)}
                        title={isSuperAdmin ? 'Verify & Lock Document (Super Admin)' : 'Only Super Admin can verify documents'}
                        className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[10px] font-bold text-emerald-400 disabled:opacity-40 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Verify
                      </button>
                    )}
                    {mode === 'admin' && (
                      <button
                        type="button"
                        disabled={isVerified ? !isSuperAdmin : !canApprove}
                        onClick={() =>
                          setRejectModal({ docKey: item.key, label: item.label, reason: '' })
                        }
                        title={
                          isVerified
                            ? isSuperAdmin
                              ? 'Unlock & Reject Verified File (Super Admin)'
                              : 'Only Super Admin can unlock Verified documents'
                            : canApprove
                            ? 'Reject & Delete File (requires re-upload)'
                            : 'Super Admin / HR Head required'
                        }
                        className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 px-2 py-1 text-[10px] font-bold text-rose-400 disabled:opacity-40 cursor-pointer"
                      >
                        <XCircle className="w-3 h-3" /> {isVerified ? 'Unlock / Reject' : 'Reject'}
                      </button>
                    )}
                    {(!isVerified || (mode === 'admin' && isSuperAdmin)) &&
                      (confirmDeleteDocKey === item.key ? (
                        <button
                          type="button"
                          onClick={() => {
                            void handleDeleteDoc(item.key);
                            setConfirmDeleteDocKey(null);
                          }}
                          onBlur={() => setConfirmDeleteDocKey(null)}
                          className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                        >
                          Confirm?
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDocKey(item.key)}
                          className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                          title="Delete File"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              )}
              {isVerified && mode === 'ess' ? (
                <div className="w-full rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-300">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Verified by Super Admin — Locked
                  </span>
                  <button
                    type="button"
                    onClick={() => handleFlagVerifiedChange(item.label, existing?.fileName)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-0.5 text-[10px] font-bold text-amber-300 cursor-pointer"
                    title="Verified documents cannot be deleted — raise a ticket to HR Head for changes"
                  >
                    <Flag className="w-3 h-3" /> Flag for Change
                  </button>
                </div>
              ) : isVerified && mode === 'admin' ? (
                <div className="w-full rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Verified &amp; Locked
                  </span>
                  <span className={`text-[10px] font-normal ${muted}`}>Super Admin only to unlock</span>
                </div>
              ) : (
                <label
                  className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed py-2 text-[11px] font-bold cursor-pointer ${
                    isRejected
                      ? 'border-rose-500/60 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                      : 'border-indigo-500/40 bg-indigo-500/5 hover:bg-indigo-500/15 text-indigo-300'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isRejected
                    ? 'Upload Fresh Copy (Rejected)'
                    : hasFile
                    ? 'Replace File (In Review)'
                    : 'Upload PDF / JPG / PNG'}
                  <input
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadDoc(item.key, e.target.files?.[0], item.customTitle);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
      {/* OTHER DOCUMENTS (ASSOCIATES & CORE TEAM — MAX 2 DOCUMENTS) */}
      {!isAdvisorVault && (
      <div className={`rounded-xl border p-4 space-y-3 text-xs ${bdr}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold text-cyan-400">
              Other Documents ({otherDocs.length} / {MAX_OTHER_DOCS} max)
            </div>
            <div className={`text-[10px] ${muted}`}>
              Up to {MAX_OTHER_DOCS} additional proofs (Address Proof, Driving Licence, Medical Fitness, Experience Cert, etc.) — enter document name first.
            </div>
          </div>
          {otherLimitReached && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
              Max {MAX_OTHER_DOCS} Reached
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            disabled={otherLimitReached}
            value={otherDocName}
            onChange={(e) => setOtherDocName(e.target.value)}
            placeholder={
              otherLimitReached
                ? `Limit of ${MAX_OTHER_DOCS} other documents reached — remove one to upload another`
                : 'Enter Document Name first (e.g. Driving Licence / Address Proof) *'
            }
            className={`flex-1 min-w-[220px] rounded-xl border px-3 py-2 text-xs outline-none disabled:opacity-50 ${inp}`}
          />
          <label
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              otherDocName.trim() && !otherLimitReached
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer'
                : 'bg-slate-700/60 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Named Document
            <input
              type="file"
              disabled={!otherDocName.trim() || otherLimitReached}
              accept=".pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                if (otherLimitReached) return;
                const cleanTitle = otherDocName.trim();
                const file = e.target.files?.[0];
                if (!cleanTitle || !file) return;
                const nextKey = makeOtherDocKey(cleanTitle);
                void handleUploadDoc(nextKey, file, cleanTitle).then(() => setOtherDocName(''));
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {otherDocs.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
            {otherDocs.map((doc) => {
              const hasFile = hasVaultFile(doc);
              const isVerified = doc.status === 'Verified' && hasFile;
              const isRejected = doc.status === 'Rejected';
              const label = getVaultDocLabel(doc);
              return (
                <div key={doc.id} className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${bdr}`}>
                  <div className="min-w-0">
                    <div className="font-bold flex items-center gap-1.5">
                      <span className="truncate">{label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold shrink-0 ${
                          isVerified
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : isRejected
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {isRejected ? 'Rejected • File Deleted' : isVerified ? 'Verified' : 'In Review'}
                      </span>
                    </div>
                    {hasFile && (
                      <div className={`font-mono text-[10px] truncate ${muted}`}>
                        {doc.fileName} • {formatFileSize(doc.sizeBytes)}
                      </div>
                    )}
                    {isRejected && (
                      <div className="text-[10px] text-rose-300 mt-0.5">
                        {doc.rejectReason || 'Rejected — file deleted, please upload a clear copy.'}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {hasFile && (
                      <button
                        type="button"
                        onClick={() => { logAudit(mode === 'ess' ? `[${scopeLabel} ESS] ${member.fullName}` : activeUser.fullName, `Previewed ${scopeLabel} Vault document: ${label}`); void openVaultDocumentPreview(member.id, doc.docKey); }}
                        className="rounded bg-indigo-500/15 hover:bg-indigo-500/25 px-2 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                      >
                        Open
                      </button>
                    )}
                    {mode === 'admin' && hasFile && !isVerified && (
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        title={isSuperAdmin ? 'Verify Document (Super Admin)' : 'Only Super Admin can verify documents'}
                        onClick={() => void handleVerify(doc.docKey, label)}
                        className="rounded bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-400 disabled:opacity-40 cursor-pointer"
                      >
                        Verify
                      </button>
                    )}
                    {mode === 'admin' && hasFile && (
                      <button
                        type="button"
                        disabled={isVerified ? !isSuperAdmin : !canApprove}
                        onClick={() => setRejectModal({ docKey: doc.docKey, label, reason: '' })}
                        title={isVerified ? 'Only Super Admin can unlock Verified documents' : 'Reject & Delete'}
                        className="rounded bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-400 disabled:opacity-40 cursor-pointer"
                      >
                        {isVerified ? 'Unlock' : 'Reject'}
                      </button>
                    )}
                    {isRejected && (
                      <label className="rounded bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer">
                        Upload Fresh Copy
                        <input
                          type="file"
                          accept=".pdf,image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            void handleUploadDoc(doc.docKey, file, label);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    )}
                    {isVerified && mode === 'ess' ? (
                      <button
                        type="button"
                        onClick={() => handleFlagVerifiedChange(label, doc.fileName)}
                        className="inline-flex items-center gap-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" /> Flag
                      </button>
                    ) : (!isVerified || (mode === 'admin' && isSuperAdmin)) ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDoc(doc.docKey)}
                        className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                        title={hasFile ? 'Delete File' : 'Remove Slot'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
      {/* Reject Document Reason Modal */}
      {rejectModal && (
        <Modal
          title={`Reject & Delete — ${rejectModal.label}`}
          subtitle={`Rejecting deletes the uploaded file and notifies the ${scopeLabel} member to upload a clear copy.`}
          onClose={() => setRejectModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form onSubmit={(e) => void handleConfirmReject(e)} className="space-y-3 text-xs">
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Rejection Reason *</label>
              <textarea
                required
                rows={3}
                value={rejectModal.reason}
                onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
                placeholder="e.g. Document blurry / name mismatch with PAN — please upload a clear PDF or JPG."
                className={`w-full rounded-xl border p-2.5 outline-none ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Reject &amp; Delete
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
