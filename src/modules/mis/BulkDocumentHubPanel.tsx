import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Loader2,
  Printer,
  Search,
  Send,
  ShieldAlert,
  Square,
} from 'lucide-react';
import type { AnyLetterKey, LetterTemplateKey } from '../../types/hrms.types';
import { LETTER_META } from '../../config/documents.config';
import { getTodayIso, parseCycle } from '../../config/statutory.config';
import { getInvoiceFinancials, resolveClientBillingMeta } from '../../engine/billing.engine';
import {
  buildBrandedFnfHtml,
  buildBrandedLetterHtml,
  buildBrandedPayslipHtml,
  openBrandedPrintWindow,
} from '../../engine/brandedPrint.engine';
import {
  buildUnifiedDispatchRecords,
  combineHtmlDocsForPrint,
  downloadBulkBinaryZip,
  downloadDocumentDispatchExcel,
  resolveFyFromDateOrCycle,
} from '../../engine/bulkDocumentExport.engine';
import { buildPayslipText, renderAutoFilledLetter } from '../../engine/documents.engine';
import {
  buildAdvisorDocFilename,
  buildBulkZipFilename,
  buildFnfFilename,
  buildInvoiceFilename,
  buildJoiningKitFilename,
  buildLetterFilename,
  buildNetPayFilename,
  buildNoteFilename,
  buildPayslipFilename,
} from '../../engine/fileNaming';
import {
  buildFnfNetPaySheet,
  buildNetPayReviewSheet,
  buildNetPaySheetPrintHtml,
  buildNetPaySheetXlsxBytes,
  buildReimbursementNetPaySheet,
  type NetPayReviewSheet,
} from '../../engine/netPaySheet.engine';
import { fnfStatementText } from '../../engine/fnf.engine';
import { buildConsultancyAgreementText } from '../../engine/internalAndConsultant.engine';
import {
  buildEnterpriseCreditDebitNotePdfHtml,
  buildEnterpriseInvoicePdfHtml,
} from '../../engine/invoicePrint.engine';
import { buildFullJoiningKitBundleHtml } from '../../engine/joiningKitPrint.engine';
import { buildBrandedPdfBytes, htmlToCleanPlainText } from '../../engine/pdfDocumentBuilder.engine';
import type { ZipBinaryEntry } from '../../engine/zipUtils';
import { AUX_UPDATED_EVENT } from '../../services/auxiliaryStore';
import {
  VAULT_DOC_CATALOG,
  buildWorkforceDocsZipFilename,
  formatFileSize,
  getVaultDocLabel,
  isOtherDocKey,
  listAllVaultDocumentsMeta,
  listVaultDocumentsWithBytes,
  type VaultDocumentMeta,
} from '../../services/documentVault';
import { findClickwrapSignature } from '../../services/clickwrap.store';
import { useConsultants } from '../../services/consultants.store';
import { useCustomLetterTemplates } from '../../services/customLetters.store';
import { useInternalStaff, type InternalLetterRelease } from '../../services/internalStaff.store';
import { isRepeatableLetter, useLetterWorkflow } from '../../services/letterWorkflow.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import {
  CORE_DEFAULT_LETTER_TEMPLATES,
  CORE_LETTER_META,
  renderCoreTeamLetter,
} from '../coreTeam/coreTeamLetters.config';
import { buildInternalEmployerClient } from '../coreTeam/coreTeamHelpers';
import { useCoreTeamCycleContext } from '../coreTeam/useCoreTeamCycleContext';

type BulkDocCategory =
  | 'letters'
  | 'uploaded_docs'
  | 'payslips'
  | 'joining_kits'
  | 'fnf_slips'
  | 'invoices'
  | 'netpay_sheets'
  | 'notes'
  | 'advisors';

type LetterDownloadScope = 'issued_only' | 'all_staff_drafts';

interface SelectableBulkRow {
  id: string;
  title: string;
  subtitle: string;
  scope: 'Associate' | 'Core Team' | 'Advisor' | 'Client';
  clientId: string;
  dateOrCycle: string;
  fy: string;
  filenamePreview: string;
  issuedBadge?: string;
}

const NON_ISSUED_WF_STATUSES = new Set([
  'Requested',
  'Client Review Pending',
  'Revision Requested',
]);

export const BulkDocumentHubPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    activeUser,
    agencyProfile,
    clients,
    associates,
    resolvedAssociates,
    payrollRows,
    payrollMap,
    leavesMap,
    claims,
    fnfs,
    invoices,
    notes,
    letterTemplates,
    minWagesConfig,
    getClientBillingOffice,
    effectivePermissions,
    logAudit,
    toast,
  } = useWorkspace();
  const {
    staff: coreStaff,
    letterReleases: coreReleases,
    coreLetterTemplates,
    coreCustomLetters,
    updateBundle: updateCoreBundle,
  } = useInternalStaff();
  const { resolvedMembers: coreResolved, payrollByStaffId: corePayrollMap } = useCoreTeamCycleContext();
  const { advisors } = useConsultants();
  const { templates: customLetterTemplates } = useCustomLetterTemplates();
  const { records: ascWorkflows, issueOrReissueLetter } = useLetterWorkflow();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [category, setCategory] = useState<BulkDocCategory>('letters');
  const [letterScope, setLetterScope] = useState<LetterDownloadScope>('issued_only');
  const [workforceFilter, setWorkforceFilter] = useState<'ALL' | 'Associate' | 'Core Team' | 'Advisor'>('ALL');
  const [vaultDocsMeta, setVaultDocsMeta] = useState<VaultDocumentMeta[]>([]);
  const [vaultVerifiedOnly, setVaultVerifiedOnly] = useState<boolean>(false);
  const [vaultDocTypeFilter, setVaultDocTypeFilter] = useState<string>('ALL');
  const [clientFilter, setClientFilter] = useState<string>('ALL');
  const [fyFilter, setFyFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [selectedLetterKeys, setSelectedLetterKeys] = useState<AnyLetterKey[]>(['appointment']);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [includeSupportingNetPay, setIncludeSupportingNetPay] = useState<boolean>(true);
  const [busyZip, setBusyZip] = useState<boolean>(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkIssueModalOpen, setBulkIssueModalOpen] = useState<boolean>(false);
  const [bulkIssueMode, setBulkIssueMode] = useState<'revise' | 'new_issue'>('revise');
  const [bulkIssueNote, setBulkIssueNote] = useState<string>('');

  const refreshVaultDocsMeta = useCallback((): void => {
    void listAllVaultDocumentsMeta().then(setVaultDocsMeta);
  }, []);

  useEffect(() => {
    refreshVaultDocsMeta();
    const onAux = (): void => refreshVaultDocsMeta();
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, [refreshVaultDocsMeta]);

  const vaultDocsByMember = useMemo(() => {
    const map = new Map<string, VaultDocumentMeta[]>();
    vaultDocsMeta.forEach((doc) => {
      if (vaultVerifiedOnly && doc.status !== 'Verified') return;
      if (vaultDocTypeFilter !== 'ALL') {
        if (vaultDocTypeFilter === 'other') {
          if (!isOtherDocKey(doc.docKey)) return;
        } else if (doc.docKey !== vaultDocTypeFilter) {
          return;
        }
      }
      const arr = map.get(doc.associateId) ?? [];
      arr.push(doc);
      map.set(doc.associateId, arr);
    });
    return map;
  }, [vaultDocsMeta, vaultVerifiedOnly, vaultDocTypeFilter]);

  const canBulkIssue =
    activeUser.role === 'Super Admin' ||
    activeUser.role === 'HR Head' ||
    effectivePermissions.canManageAssociates;

  // Map issued letter keys per person for fast Issued-Only filtering
  const issuedAscKeysByPerson = useMemo(() => {
    const map = new Map<string, Set<string>>();
    ascWorkflows.forEach((wf) => {
      if (wf.version >= 1 && !NON_ISSUED_WF_STATUSES.has(wf.status)) {
        const set = map.get(wf.associateId) ?? new Set<string>();
        set.add(wf.letterKey);
        map.set(wf.associateId, set);
      }
    });
    return map;
  }, [ascWorkflows]);

  const issuedCoreKeysByPerson = useMemo(() => {
    const map = new Map<string, Set<string>>();
    coreReleases.forEach((rel) => {
      if (rel.version >= 1) {
        const set = map.get(rel.staffId) ?? new Set<string>();
        set.add(rel.letterKey);
        map.set(rel.staffId, set);
      }
    });
    return map;
  }, [coreReleases]);

  const unifiedDispatch = useMemo(() => {
    const coreMetaMap = new Map(
      coreStaff.map((s) => [
        s.id,
        {
          empCode: s.empCode || s.applicationRef || s.id,
          fullName: s.fullName,
          department: s.department || 'Core Team',
        },
      ])
    );
    return buildUnifiedDispatchRecords({
      associateWorkflows: ascWorkflows,
      coreReleases,
      coreStaffMeta: coreMetaMap,
    });
  }, [ascWorkflows, coreReleases, coreStaff]);

  const allLetterOptions = useMemo(() => {
    const standard = LETTER_META.map((m) => ({
      key: m.key as AnyLetterKey,
      title: m.title,
      isCustom: false,
    }));
    const customMap = new Map<AnyLetterKey, { key: AnyLetterKey; title: string; isCustom: boolean }>();
    customLetterTemplates.forEach((ct) => {
      const k = `custom:${ct.id}` as AnyLetterKey;
      customMap.set(k, { key: k, title: ct.title, isCustom: true });
    });
    coreCustomLetters.forEach((ct) => {
      const k = `custom:${ct.id}` as AnyLetterKey;
      if (!customMap.has(k)) {
        customMap.set(k, { key: k, title: ct.title, isCustom: true });
      }
    });
    // Also surface any previously issued custom:* letters even if template was removed
    ascWorkflows.forEach((wf) => {
      if (wf.letterKey.startsWith('custom:') && !customMap.has(wf.letterKey)) {
        customMap.set(wf.letterKey, { key: wf.letterKey, title: wf.letterTitle, isCustom: true });
      }
    });
    coreReleases.forEach((rel) => {
      if (rel.letterKey.startsWith('custom:') && !customMap.has(rel.letterKey)) {
        customMap.set(rel.letterKey, { key: rel.letterKey, title: rel.title, isCustom: true });
      }
    });
    return [...standard, ...Array.from(customMap.values())];
  }, [customLetterTemplates, coreCustomLetters, ascWorkflows, coreReleases]);

  const toggleLetterKey = (k: AnyLetterKey): void => {
    setSelectedLetterKeys((prev) =>
      prev.includes(k) ? (prev.length > 1 ? prev.filter((x) => x !== k) : prev) : [...prev, k]
    );
  };

  const rows = useMemo<SelectableBulkRow[]>(() => {
    const list: SelectableBulkRow[] = [];
    const matchesDateRange = (iso?: string): boolean => {
      if (!iso) return true;
      const d = iso.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    if (category === 'letters' || category === 'payslips' || category === 'joining_kits') {
      if (workforceFilter === 'ALL' || workforceFilter === 'Associate') {
        resolvedAssociates.forEach((a) => {
          if (category === 'payslips' && !payrollMap.get(a.id)) return;
          if (!matchesDateRange(a.joiningDate)) return;

          let issuedBadge: string | undefined;
          if (category === 'letters') {
            const issuedSet = issuedAscKeysByPerson.get(a.id);
            const matchedIssuedKeys = selectedLetterKeys.filter((lk) => issuedSet?.has(lk));
            if (letterScope === 'issued_only' && matchedIssuedKeys.length === 0) return;
            issuedBadge =
              matchedIssuedKeys.length > 0
                ? `${matchedIssuedKeys.length} Issued`
                : 'Unissued (Draft)';
          }

          const fy = resolveFyFromDateOrCycle(category === 'payslips' ? activeCycle : a.joiningDate);
          const preview =
            category === 'payslips'
              ? buildPayslipFilename({ empCode: a.empCode || a.id, fullName: a.fullName, cycle: activeCycle, ext: 'pdf' })
              : category === 'joining_kits'
              ? buildJoiningKitFilename({ empCodeOrRef: a.empCode || a.applicationRef || a.id, fullName: a.fullName, ext: 'pdf' })
              : buildLetterFilename({
                  letterKey: selectedLetterKeys[0] || 'appointment',
                  customTitle: allLetterOptions.find((o) => o.key === selectedLetterKeys[0])?.title,
                  empCodeOrRef: a.empCode || a.applicationRef || a.id,
                  fullName: a.fullName,
                  isPreJoining: a.status === 'Pre-Joining',
                  ext: 'pdf',
                });
          list.push({
            id: `asc:${a.id}`,
            title: a.fullName,
            subtitle: `${a.empCode || a.applicationRef || a.id} • ${a.clientName} • ${a.status}`,
            scope: 'Associate',
            clientId: a.clientId,
            dateOrCycle: category === 'payslips' ? activeCycle : a.joiningDate,
            fy,
            filenamePreview: preview,
            issuedBadge,
          });
        });
      }
      if (workforceFilter === 'ALL' || workforceFilter === 'Core Team') {
        coreResolved.forEach((s) => {
          if (category === 'payslips' && !corePayrollMap.get(s.id)) return;
          if (!matchesDateRange(s.joiningDate)) return;

          let issuedBadge: string | undefined;
          if (category === 'letters') {
            const issuedSet = issuedCoreKeysByPerson.get(s.id);
            const matchedIssuedKeys = selectedLetterKeys.filter((lk) => issuedSet?.has(lk));
            if (letterScope === 'issued_only' && matchedIssuedKeys.length === 0) return;
            issuedBadge =
              matchedIssuedKeys.length > 0
                ? `${matchedIssuedKeys.length} Issued`
                : 'Unissued (Draft)';
          }

          const fy = resolveFyFromDateOrCycle(category === 'payslips' ? activeCycle : s.joiningDate);
          const preview =
            category === 'payslips'
              ? buildPayslipFilename({ empCode: s.empCode || s.id, fullName: s.fullName, cycle: activeCycle, isCoreTeam: true, ext: 'pdf' })
              : category === 'joining_kits'
              ? buildJoiningKitFilename({ empCodeOrRef: s.empCode || s.applicationRef || s.id, fullName: s.fullName, ext: 'pdf' })
              : buildLetterFilename({
                  letterKey: selectedLetterKeys[0] || 'appointment',
                  customTitle: allLetterOptions.find((o) => o.key === selectedLetterKeys[0])?.title,
                  empCodeOrRef: s.empCode || s.applicationRef || s.id,
                  fullName: s.fullName,
                  isCoreTeam: true,
                  isPreJoining: s.status === 'Pre-Joining',
                  ext: 'pdf',
                });
          list.push({
            id: `core:${s.id}`,
            title: s.fullName,
            subtitle: `${s.empCode || s.applicationRef || s.id} • ${s.department || 'Core Team'} • ${s.status}`,
            scope: 'Core Team',
            clientId: 'INTERNAL',
            dateOrCycle: category === 'payslips' ? activeCycle : s.joiningDate,
            fy,
            filenamePreview: preview,
            issuedBadge,
          });
        });
      }
    } else if (category === 'uploaded_docs') {
      if (workforceFilter === 'ALL' || workforceFilter === 'Associate') {
        resolvedAssociates.forEach((a) => {
          const docs = vaultDocsByMember.get(a.id) ?? [];
          if (docs.length === 0) return;
          if (!matchesDateRange(a.joiningDate)) return;
          const verifiedCount = docs.filter((d) => d.status === 'Verified').length;
          const totalBytes = docs.reduce((s, d) => s + d.sizeBytes, 0);
          const idCode = a.empCode || a.applicationRef || a.id;
          list.push({
            id: `asc:${a.id}`,
            title: a.fullName,
            subtitle: `${idCode} • ${a.clientName} • ${docs.length} file(s) (${formatFileSize(totalBytes)})`,
            scope: 'Associate',
            clientId: a.clientId,
            dateOrCycle: docs[0]?.uploadedAt?.slice(0, 10) || a.joiningDate,
            fy: resolveFyFromDateOrCycle(a.joiningDate),
            filenamePreview: buildWorkforceDocsZipFilename(idCode, a.fullName),
            issuedBadge: `${docs.length} File${docs.length === 1 ? '' : 's'} • ${verifiedCount} Verified`,
          });
        });
      }
      if (workforceFilter === 'ALL' || workforceFilter === 'Core Team') {
        coreResolved.forEach((s) => {
          const docs = vaultDocsByMember.get(s.id) ?? [];
          if (docs.length === 0) return;
          if (!matchesDateRange(s.joiningDate)) return;
          const verifiedCount = docs.filter((d) => d.status === 'Verified').length;
          const totalBytes = docs.reduce((acc, d) => acc + d.sizeBytes, 0);
          const idCode = s.empCode || s.applicationRef || s.id;
          list.push({
            id: `core:${s.id}`,
            title: s.fullName,
            subtitle: `${idCode} • ${s.department || 'Core Team'} • ${docs.length} file(s) (${formatFileSize(totalBytes)})`,
            scope: 'Core Team',
            clientId: 'INTERNAL',
            dateOrCycle: docs[0]?.uploadedAt?.slice(0, 10) || s.joiningDate,
            fy: resolveFyFromDateOrCycle(s.joiningDate),
            filenamePreview: buildWorkforceDocsZipFilename(idCode, s.fullName),
            issuedBadge: `${docs.length} File${docs.length === 1 ? '' : 's'} • ${verifiedCount} Verified`,
          });
        });
      }
      if (workforceFilter === 'ALL' || workforceFilter === 'Advisor') {
        advisors.forEach((adv) => {
          const docs = vaultDocsByMember.get(adv.id) ?? [];
          if (docs.length === 0) return;
          if (!matchesDateRange(adv.joiningDate)) return;
          const verifiedCount = docs.filter((d) => d.status === 'Verified').length;
          const totalBytes = docs.reduce((acc, d) => acc + d.sizeBytes, 0);
          const idCode = adv.empCode || adv.id;
          list.push({
            id: `adv:${adv.id}`,
            title: adv.fullName,
            subtitle: `${idCode} • ${adv.clientName || 'Internal Advisory'} • ${docs.length} file(s) (${formatFileSize(totalBytes)})`,
            scope: 'Advisor',
            clientId: adv.clientId || 'INTERNAL',
            dateOrCycle: docs[0]?.uploadedAt?.slice(0, 10) || adv.joiningDate,
            fy: resolveFyFromDateOrCycle(adv.joiningDate),
            filenamePreview: buildWorkforceDocsZipFilename(idCode, adv.fullName),
            issuedBadge: `${docs.length} File${docs.length === 1 ? '' : 's'} • ${verifiedCount} Verified`,
          });
        });
      }
    } else if (category === 'fnf_slips') {
      fnfs.forEach((f) => {
        if (!matchesDateRange(f.lastWorkingDay)) return;
        list.push({
          id: `fnf:${f.id}`,
          title: f.fullName,
          subtitle: `${f.empCode} • ${f.clientName} • LWD ${f.lastWorkingDay} • ${f.status}`,
          scope: 'Associate',
          clientId: f.clientId || '',
          dateOrCycle: f.lastWorkingDay,
          fy: resolveFyFromDateOrCycle(f.lastWorkingDay),
          filenamePreview: buildFnfFilename({ empCode: f.empCode, fullName: f.fullName, lwdIso: f.lastWorkingDay, ext: 'pdf' }),
        });
      });
    } else if (category === 'invoices') {
      invoices.forEach((inv) => {
        if (!matchesDateRange(inv.issueDate)) return;
        const fin = getInvoiceFinancials(inv, notes);
        list.push({
          id: `inv:${inv.id}`,
          title: inv.invoiceNo,
          subtitle: `${inv.clientName} • ${inv.category} • ${inv.billingMonth} • ${fin.workflowStage}`,
          scope: 'Client',
          clientId: inv.clientId,
          dateOrCycle: inv.issueDate,
          fy: resolveFyFromDateOrCycle(inv.issueDate || inv.billingMonth),
          filenamePreview: buildInvoiceFilename({
            invoiceNo: inv.invoiceNo,
            category: inv.category,
            billingMonth: inv.billingMonth,
            isFinalIrn: fin.workflowStage === 'Final IRN',
            ext: 'pdf',
          }),
        });
      });
    } else if (category === 'netpay_sheets') {
      invoices
        .filter((inv) => inv.category === 'Payroll' || inv.category === 'Reimbursement' || inv.category === 'F&F')
        .forEach((inv) => {
          if (!matchesDateRange(inv.issueDate)) return;
          list.push({
            id: `np:${inv.id}`,
            title: `NetPay Sheet — ${inv.invoiceNo}`,
            subtitle: `${inv.clientName} • ${inv.category} • ${inv.billingMonth}`,
            scope: 'Client',
            clientId: inv.clientId,
            dateOrCycle: inv.issueDate,
            fy: resolveFyFromDateOrCycle(inv.issueDate || inv.billingMonth),
            filenamePreview: buildNetPayFilename({
              invoiceNo: inv.invoiceNo,
              category: inv.category,
              billingMonth: inv.billingMonth,
              ext: 'xlsx',
            }),
          });
        });
    } else if (category === 'notes') {
      notes.forEach((n) => {
        if (!matchesDateRange(n.issueDate)) return;
        list.push({
          id: `note:${n.id}`,
          title: n.noteNo,
          subtitle: `${n.clientName} • ${n.type === 'CN' ? 'Credit Note' : 'Debit Note'} • ${n.issueDate}`,
          scope: 'Client',
          clientId: n.clientId,
          dateOrCycle: n.issueDate,
          fy: resolveFyFromDateOrCycle(n.issueDate),
          filenamePreview: buildNoteFilename({ noteNo: n.noteNo, type: n.type, dateOrMonth: n.issueDate, ext: 'pdf' }),
        });
      });
    } else if (category === 'advisors') {
      advisors.forEach((adv) => {
        if (!matchesDateRange(adv.joiningDate)) return;
        list.push({
          id: `adv:${adv.id}`,
          title: adv.fullName,
          subtitle: `${adv.empCode || adv.id} • ${adv.clientName || 'Internal Advisory'} • ${adv.status}`,
          scope: 'Advisor',
          clientId: adv.clientId || 'INTERNAL',
          dateOrCycle: adv.joiningDate,
          fy: resolveFyFromDateOrCycle(adv.joiningDate),
          filenamePreview: buildAdvisorDocFilename({ docShort: 'Agr', empCode: adv.empCode || adv.id, fullName: adv.fullName, ext: 'pdf' }),
        });
      });
    }

    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (clientFilter !== 'ALL' && r.clientId !== clientFilter) return false;
      if (fyFilter !== 'ALL' && r.fy !== fyFilter) return false;
      if (!q) return true;
      return `${r.title} ${r.subtitle} ${r.filenamePreview}`.toLowerCase().includes(q);
    });
  }, [
    category,
    letterScope,
    workforceFilter,
    resolvedAssociates,
    coreResolved,
    payrollMap,
    corePayrollMap,
    fnfs,
    invoices,
    notes,
    advisors,
    selectedLetterKeys,
    issuedAscKeysByPerson,
    issuedCoreKeysByPerson,
    vaultDocsByMember,
    activeCycle,
    fromDate,
    toDate,
    clientFilter,
    fyFilter,
    search,
  ]);

  const activeSelection = useMemo(() => {
    const visibleSet = new Set(rows.map((r) => r.id));
    return selectedIds.filter((id) => visibleSet.has(id));
  }, [rows, selectedIds]);

  const fyOptions = useMemo(() => {
    const { year, monthIndex } = parseCycle(activeCycle);
    const curFyStart = monthIndex >= 4 ? year : year - 1;
    const set = new Set<string>();
    for (let y = curFyStart - 2; y <= curFyStart + 2; y += 1) {
      set.add(`FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`);
    }
    rows.forEach((r) => {
      if (r.fy) set.add(r.fy);
    });
    return Array.from(set).sort();
  }, [activeCycle, rows]);

  const allSelected = rows.length > 0 && activeSelection.length === rows.length;

  /** Generates real `.pdf` binary entries (for Bulk ZIP) and/or printable A4 HTML docs */
  const generateBulkPayload = async (opts: {
    mode: 'pdf_zip' | 'print_html';
    forceAllStaffDrafts?: boolean;
  }): Promise<{ pdfEntries: ZipBinaryEntry[]; htmlDocs: string[]; skipped: number }> => {
    const effectiveScope: LetterDownloadScope = opts.forceAllStaffDrafts ? 'all_staff_drafts' : letterScope;

    // When secondary "Download Drafts for Everyone" is clicked while in issued_only view, pull all matching staff
    let targetIds: string[];
    if (category === 'letters' && opts.forceAllStaffDrafts && letterScope === 'issued_only') {
      const q = search.trim().toLowerCase();
      targetIds = [];
      if (workforceFilter === 'ALL' || workforceFilter === 'Associate') {
        resolvedAssociates.forEach((a) => {
          if (clientFilter !== 'ALL' && a.clientId !== clientFilter) return;
          if (fyFilter !== 'ALL' && resolveFyFromDateOrCycle(a.joiningDate) !== fyFilter) return;
          if (q && !`${a.fullName} ${a.empCode} ${a.clientName}`.toLowerCase().includes(q)) return;
          targetIds.push(`asc:${a.id}`);
        });
      }
      if (workforceFilter === 'ALL' || workforceFilter === 'Core Team') {
        coreResolved.forEach((s) => {
          if (clientFilter !== 'ALL' && clientFilter !== 'INTERNAL') return;
          if (fyFilter !== 'ALL' && resolveFyFromDateOrCycle(s.joiningDate) !== fyFilter) return;
          if (q && !`${s.fullName} ${s.empCode} ${s.department}`.toLowerCase().includes(q)) return;
          targetIds.push(`core:${s.id}`);
        });
      }
    } else {
      targetIds = activeSelection.length > 0 ? activeSelection : rows.map((r) => r.id);
    }

    const pdfEntries: ZipBinaryEntry[] = [];
    const htmlDocs: string[] = [];
    let skipped = 0;

    const internalClient = buildInternalEmployerClient(agencyProfile);
    const ascById = new Map(resolvedAssociates.map((a) => [a.id, a]));
    const coreById = new Map(coreResolved.map((s) => [s.id, s]));
    const fnfById = new Map(fnfs.map((f) => [f.id, f]));
    const invById = new Map(invoices.map((i) => [i.id, i]));
    const noteById = new Map(notes.map((n) => [n.id, n]));
    const advById = new Map(advisors.map((a) => [a.id, a]));
    const cliById = new Map(clients.map((c) => [c.id, c]));

    const dedupeName = (name: string): string => {
      if (!pdfEntries.some((e) => e.name === name)) return name;
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '';
      let n = 2;
      while (pdfEntries.some((e) => e.name === `${stem}_${n}${ext}`)) n += 1;
      return `${stem}_${n}${ext}`;
    };

    if (opts.mode === 'pdf_zip') {
      setZipProgress({ done: 0, total: targetIds.length });
    }
    for (let idx = 0; idx < targetIds.length; idx += 1) {
      const rawId = targetIds[idx];
      if (opts.mode === 'pdf_zip') {
        setZipProgress({ done: idx + 1, total: targetIds.length });
        // Yield to UI thread every 3 docs so browser stays responsive during large ZIP builds
        if (idx > 0 && idx % 3 === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }
      }
      const [prefix, entityId] = rawId.split(':');

      if (category === 'letters') {
        const isCore = prefix === 'core';
        const member = isCore ? coreById.get(entityId) : ascById.get(entityId);
        if (!member) continue;
        const office = isCore ? agencyProfile : getClientBillingOffice(member.clientId);

        for (const lk of selectedLetterKeys) {
          const isCustom = lk.startsWith('custom:');
          const customId = isCustom ? lk.slice('custom:'.length) : '';
          const ascCustomTpl = isCustom ? customLetterTemplates.find((c) => c.id === customId) : undefined;
          const coreCustomTpl = isCustom ? coreCustomLetters.find((c) => c.id === customId) : undefined;
          const stdKey = !isCustom ? (lk as LetterTemplateKey) : undefined;
          const meta = !isCustom
            ? isCore
              ? CORE_LETTER_META.find((m) => m.key === stdKey)
              : LETTER_META.find((m) => m.key === stdKey)
            : undefined;

          if (!isCustom && meta?.idPolicy === 'associate' && member.status === 'Pre-Joining') {
            skipped += 1;
            continue;
          }

          const matchedWf = !isCore
            ? ascWorkflows
                .filter(
                  (w) =>
                    w.associateId === member.id &&
                    w.letterKey === lk &&
                    w.version >= 1 &&
                    !NON_ISSUED_WF_STATUSES.has(w.status)
                )
                .sort((a, b) => (b.occurrenceNo ?? 1) - (a.occurrenceNo ?? 1) || b.version - a.version)[0]
            : undefined;
          const matchedCore = isCore
            ? coreReleases
                .filter((r) => r.staffId === member.id && r.letterKey === lk && r.version >= 1)
                .sort((a, b) => (b.occurrenceNo ?? 1) - (a.occurrenceNo ?? 1) || b.version - a.version)[0]
            : undefined;

          // Strict Issued-Only Guard: skip if this letter was never issued to this person
          if (effectiveScope === 'issued_only' && !matchedWf && !matchedCore) {
            skipped += 1;
            continue;
          }

          const customBodyRaw = isCore
            ? coreCustomTpl?.body ?? ascCustomTpl?.bodyTemplate ?? ''
            : ascCustomTpl?.bodyTemplate ?? coreCustomTpl?.body ?? '';

          if (isCustom && !matchedWf?.issuedText && !matchedCore?.issuedText && !customBodyRaw) {
            skipped += 1;
            continue;
          }

          const resolvedTitle = isCustom
            ? matchedWf?.letterTitle || matchedCore?.title || ascCustomTpl?.title || coreCustomTpl?.title || 'Custom Letter'
            : meta?.title || lk;
          const resolvedSubtitle = isCustom
            ? matchedWf?.customSubtitle || matchedCore?.customSubtitle || ascCustomTpl?.subtitle || coreCustomTpl?.subtitle || 'PRIVATE & CONFIDENTIAL  •  CUSTOM CONSENT RECORD'
            : ('bannerSubtitle' in (meta ?? {}) ? (meta as { bannerSubtitle?: string }).bannerSubtitle : undefined) ||
              (isCore
                ? 'PRIVATE & CONFIDENTIAL  •  CORE TEAM OFFICIAL HR RECORD'
                : 'PRIVATE & CONFIDENTIAL  •  OFFICIAL HR LIFECYCLE RECORD');
          const resolvedCode = isCustom ? coreCustomTpl?.code || 'CST' : meta?.code || lk.toUpperCase();
          const requiresAccept = isCustom
            ? Boolean(matchedWf?.requiresConsent ?? matchedCore?.requiresAcceptance ?? ascCustomTpl?.requiresConsent ?? coreCustomTpl?.requiresAcceptance ?? true)
            : Boolean(meta?.requiresAcceptanceBlock);

          const renderedText =
            matchedWf?.issuedText ||
            matchedCore?.issuedText ||
            (isCore
              ? renderCoreTeamLetter({
                  template: isCustom
                    ? customBodyRaw
                    : coreLetterTemplates[stdKey!] ?? CORE_DEFAULT_LETTER_TEMPLATES[stdKey!] ?? '',
                  member,
                  fnfs,
                  cycle: activeCycle,
                  minWagesTable: minWagesConfig.table,
                  agency: office,
                })
              : renderAutoFilledLetter(
                  isCustom ? customBodyRaw : letterTemplates[stdKey!],
                  member,
                  clients,
                  fnfs,
                  activeCycle,
                  minWagesConfig.table,
                  office
                ));

          const instNo = matchedWf?.occurrenceNo ?? matchedCore?.occurrenceNo ?? 1;
          const verNo = matchedWf?.version ?? matchedCore?.version ?? 1;

          if (opts.mode === 'print_html') {
            htmlDocs.push(
              buildBrandedLetterHtml({
                letterKey: lk,
                renderedText,
                associate: member,
                cycle: activeCycle,
                agency: office,
                minWagesTable: minWagesConfig.table,
                customTitle: isCustom ? resolvedTitle : undefined,
                customSubtitle: isCustom ? resolvedSubtitle : undefined,
                customCode: isCustom ? resolvedCode : undefined,
                requiresAcceptance: isCustom ? requiresAccept : undefined,
                instanceNo: instNo,
                versionNo: verNo,
                isCoreTeam: isCore,
              })
            );
          } else {
            const isOffer = !isCustom && meta?.idPolicy === 'application';
            const idLabel = isOffer ? 'Application ID' : isCore ? 'Core Team ID' : 'Associate ID';
            const idVal = isOffer
              ? member.applicationRef || 'APP-PENDING'
              : member.empCode || member.applicationRef || member.id;
            const cwSig = findClickwrapSignature(member.id, 'letter', lk);
            const pdfBytes = await buildBrandedPdfBytes({
              title: resolvedTitle,
              subtitle: resolvedSubtitle,
              deptLabel: 'HUMAN RESOURCES & PEOPLE OPERATIONS',
              metaGrid: [
                { label: idLabel, value: idVal, mono: true },
                { label: 'Date of Issue', value: matchedWf?.issuedOn || matchedCore?.releasedOn || getTodayIso(), mono: true },
                {
                  label: isCore ? 'Department / HQ' : 'Client / Deployment',
                  value: isCore
                    ? `${member.department || 'Core Team'} (${member.state})`
                    : `${member.clientName} (${member.state})`,
                },
              ],
              bodyText: renderedText,
              agency: office,
              footerRef: `Ref: APX/${resolvedCode}/${idVal}`,
              includeSignatoryBlock: true,
              clickwrap: cwSig ?? undefined,
              acceptanceBox: requiresAccept
                ? {
                    heading: isOffer
                      ? 'Candidate Acceptance & Pre-Joining Consent'
                      : lk === 'showCause' || lk === 'secondShowCause'
                      ? 'Associate Receipt Acknowledgement (Non-Admission)'
                      : lk === 'warning'
                      ? 'Associate Receipt Acknowledgement'
                      : 'Employee Declaration & Acceptance',
                    declaration: `I, **${member.fullName}** (${idLabel}: **${idVal}**), confirm that I have read, understood, and accepted the terms stated in this ${resolvedTitle}.`,
                    signatureLabel: isOffer ? 'Candidate Signature' : 'Employee Signature',
                    idLabel,
                    idValue: idVal,
                    state: member.state,
                  }
                : undefined,
            });
            const fname = dedupeName(
              buildLetterFilename({
                letterKey: lk,
                customTitle: isCustom ? resolvedTitle : undefined,
                empCodeOrRef: member.empCode || member.applicationRef || member.id,
                fullName: member.fullName,
                isCoreTeam: isCore,
                isPreJoining: member.status === 'Pre-Joining',
                instanceNo: instNo,
                versionNo: verNo,
                ext: 'pdf',
              })
            );
            pdfEntries.push({ name: fname, data: pdfBytes });
          }
        }
      } else if (category === 'payslips') {
        const isCore = prefix === 'core';
        const member = isCore ? coreById.get(entityId) : ascById.get(entityId);
        const pr = isCore ? corePayrollMap.get(entityId) : payrollMap.get(entityId);
        if (!member || !pr) {
          skipped += 1;
          continue;
        }
        const office = isCore ? agencyProfile : getClientBillingOffice(member.clientId);
        if (opts.mode === 'print_html') {
          htmlDocs.push(
            buildBrandedPayslipHtml({
              associate: member,
              payroll: pr,
              cycle: activeCycle,
              leavesMap,
              clients: isCore ? [internalClient] : clients,
              agency: office,
              isCoreTeam: isCore,
            })
          );
        } else {
          const slipTxt = buildPayslipText(
            member,
            pr,
            activeCycle,
            leavesMap,
            isCore ? [internalClient] : clients,
            office
          );
          const pdfBytes = await buildBrandedPdfBytes({
            title: `PAYSLIP — ${activeCycle}`,
            subtitle: isCore ? 'CORE TEAM MONTHLY SALARY STATEMENT' : 'MONTHLY SALARY STATEMENT',
            metaRows: [
              ['Employee', `${member.fullName} (${member.empCode || member.id})`],
              ['Client / Dept', isCore ? member.department || 'Core Team' : member.clientName],
              ['Payable Days', `${pr.payableDays} / ${pr.totalDays}`],
              ['Net Take-Home', `Rs.${pr.netTakeHome.toLocaleString('en-IN')}`],
            ],
            bodyText: slipTxt,
            agency: office,
            footerRef: `Payslip ${activeCycle} | ID: ${member.empCode || member.id}`,
          });
          const fname = dedupeName(
            buildPayslipFilename({
              empCode: member.empCode || member.id,
              fullName: member.fullName,
              cycle: activeCycle,
              isCoreTeam: isCore,
              ext: 'pdf',
            })
          );
          pdfEntries.push({ name: fname, data: pdfBytes });
        }
      } else if (category === 'joining_kits') {
        const isCore = prefix === 'core';
        const member = isCore ? coreById.get(entityId) : ascById.get(entityId);
        if (!member) continue;
        const office = isCore ? agencyProfile : getClientBillingOffice(member.clientId);
        const html = buildFullJoiningKitBundleHtml({
          associate: member,
          clients: isCore ? [internalClient] : clients,
          agency: office,
        });
        if (opts.mode === 'print_html') {
          htmlDocs.push(html);
        } else {
          const pdfBytes = await buildBrandedPdfBytes({
            title: 'STATUTORY JOINING KIT (5 FORMS)',
            subtitle: 'Form 11 (EPFO) • Form 2 • Form III (Gratuity) • ESIC Form 1 • DPDP Privacy & NDA',
            metaRows: [
              ['Employee', `${member.fullName} (${member.empCode || member.applicationRef || member.id})`],
              ['Client / Dept', isCore ? member.department || 'Core Team' : member.clientName],
            ],
            bodyText: htmlToCleanPlainText(html),
            agency: office,
            footerRef: `Joining Kit | ${member.empCode || member.applicationRef || member.id}`,
          });
          const fname = dedupeName(
            buildJoiningKitFilename({
              empCodeOrRef: member.empCode || member.applicationRef || member.id,
              fullName: member.fullName,
              ext: 'pdf',
            })
          );
          pdfEntries.push({ name: fname, data: pdfBytes });
        }
      } else if (category === 'fnf_slips') {
        const rec = fnfById.get(entityId);
        if (!rec) continue;
        const office = getClientBillingOffice(rec.clientId);
        const cli = (rec.clientId ? cliById.get(rec.clientId) : undefined) ?? clients.find((c) => c.name === rec.clientName) ?? internalClient;
        const fnfBillMeta = resolveClientBillingMeta(cli, office);
        const fnfSheet = includeSupportingNetPay
          ? buildFnfNetPaySheet({
              invoiceId: rec.id,
              invoiceNo: rec.billedInvoiceNo || rec.empCode,
              client: cli,
              cycle: activeCycle,
              fnfs: [rec],
              associates,
              gstType: fnfBillMeta.gstType,
              gstRate: fnfBillMeta.gstRate,
              generatedBy: activeUser.fullName,
              agency: office,
            })
          : null;

        if (opts.mode === 'print_html') {
          htmlDocs.push(buildBrandedFnfHtml({ record: rec, associates, agency: office }));
          if (fnfSheet) htmlDocs.push(buildNetPaySheetPrintHtml(fnfSheet, office, false));
        } else {
          const txt = fnfStatementText(rec, associates, office);
          const pdfBytes = await buildBrandedPdfBytes({
            title: 'FULL & FINAL SETTLEMENT STATEMENT',
            subtitle: `${rec.exitMode || 'Clean Exit'} • LWD ${rec.lastWorkingDay}`,
            metaRows: [
              ['Employee', `${rec.fullName} (${rec.empCode})`],
              ['Client', rec.clientName],
              ['Status', rec.status],
              ['LWD', rec.lastWorkingDay],
            ],
            bodyText: txt,
            agency: office,
            footerRef: `F&F Ref: ${rec.id} | ID: ${rec.empCode}`,
          });
          const fname = dedupeName(
            buildFnfFilename({ empCode: rec.empCode, fullName: rec.fullName, lwdIso: rec.lastWorkingDay, ext: 'pdf' })
          );
          pdfEntries.push({ name: fname, data: pdfBytes });
          if (fnfSheet) {
            const npXlsxBytes = buildNetPaySheetXlsxBytes(fnfSheet, false);
            const npName = dedupeName(
              buildNetPayFilename({
                invoiceNo: rec.billedInvoiceNo || rec.empCode,
                category: 'F&F',
                billingMonth: rec.lastWorkingDay,
                ext: 'xlsx',
              })
            );
            pdfEntries.push({ name: npName, data: npXlsxBytes });
          }
        }
      } else if (category === 'invoices' || category === 'netpay_sheets') {
        const inv = invById.get(entityId);
        if (!inv) continue;
        const cli = cliById.get(inv.clientId) ?? internalClient;
        const office = getClientBillingOffice(inv.clientId);
        const fin = getInvoiceFinancials(inv, notes);
        const linkedNotes = notes.filter((n) => n.invoiceId === inv.id);

        const buildSupportingSheet = (): NetPayReviewSheet | null => {
          if (inv.category === 'Payroll') {
            const cliRows = payrollRows.filter(
              (r) => ascById.get(r.associateId)?.clientId === inv.clientId || r.clientName === inv.clientName
            );
            return buildNetPayReviewSheet({
              invoiceId: inv.id,
              invoiceNo: inv.invoiceNo,
              client: cli,
              cycle: inv.billingMonth,
              payrollRows: cliRows,
              associates,
              includeSetupFees: false,
              gstType: inv.gstType,
              gstRate: inv.gstRate,
              generatedBy: activeUser.fullName,
              poNumber: inv.poNumber,
              locationLabel: inv.locationLabel,
              agency: office,
            });
          }
          if (inv.category === 'Reimbursement') {
            const matchedClaims = claims.filter(
              (c) => c.billedInvoiceNo === inv.invoiceNo || (inv.sourceIds ?? []).includes(c.id) || (c.clientName === inv.clientName && c.billableToClient)
            );
            return buildReimbursementNetPaySheet({
              invoiceId: inv.id,
              invoiceNo: inv.invoiceNo,
              client: cli,
              cycle: inv.billingMonth,
              claims: matchedClaims,
              associates,
              gstType: inv.gstType,
              gstRate: inv.gstRate,
              generatedBy: activeUser.fullName,
              poNumber: inv.poNumber,
              agency: office,
            });
          }
          if (inv.category === 'F&F') {
            const matchedFnfs = fnfs.filter(
              (f) => f.billedInvoiceNo === inv.invoiceNo || (inv.sourceIds ?? []).includes(f.id) || f.clientId === inv.clientId
            );
            return buildFnfNetPaySheet({
              invoiceId: inv.id,
              invoiceNo: inv.invoiceNo,
              client: cli,
              cycle: inv.billingMonth,
              fnfs: matchedFnfs,
              associates,
              gstType: inv.gstType,
              gstRate: inv.gstRate,
              generatedBy: activeUser.fullName,
              poNumber: inv.poNumber,
              agency: office,
            });
          }
          return null;
        };

        if (category === 'invoices') {
          const html = buildEnterpriseInvoicePdfHtml({
            inv,
            fin,
            client: cli,
            agency: office,
            linkedNotes,
          });
          if (opts.mode === 'print_html') {
            htmlDocs.push(html);
          } else {
            const pdfBytes = await buildBrandedPdfBytes({
              title: fin.workflowStage === 'Final IRN' ? `TAX INVOICE — ${inv.invoiceNo}` : `PROFORMA INVOICE — ${inv.invoiceNo}`,
              subtitle: `${inv.clientName} • ${inv.category} • ${inv.billingMonth}`,
              metaRows: [
                ['Invoice No', inv.invoiceNo],
                ['Issue / Due Date', `${inv.issueDate} / ${inv.dueDate}`],
                ['Taxable + GST', `Rs.${inv.taxableValue.toLocaleString('en-IN')} + Rs.${inv.gstAmount.toLocaleString('en-IN')}`],
                ['Gross Total', `Rs.${inv.totalAmount.toLocaleString('en-IN')}`],
              ],
              bodyText: htmlToCleanPlainText(html),
              agency: office,
              footerRef: `Invoice: ${inv.invoiceNo} | Stage: ${fin.workflowStage}`,
            });
            const fname = dedupeName(
              buildInvoiceFilename({
                invoiceNo: inv.invoiceNo,
                category: inv.category,
                billingMonth: inv.billingMonth,
                isFinalIrn: fin.workflowStage === 'Final IRN',
                ext: 'pdf',
              })
            );
            pdfEntries.push({ name: fname, data: pdfBytes });
          }
        }

        if (category === 'netpay_sheets' || includeSupportingNetPay) {
          const npSheet = buildSupportingSheet();
          if (npSheet) {
            if (opts.mode === 'print_html') {
              htmlDocs.push(buildNetPaySheetPrintHtml(npSheet, office, false));
            } else {
              const npXlsxBytes = buildNetPaySheetXlsxBytes(npSheet, false);
              const npName = dedupeName(
                buildNetPayFilename({
                  invoiceNo: inv.invoiceNo,
                  category: inv.category,
                  billingMonth: inv.billingMonth,
                  ext: 'xlsx',
                })
              );
              pdfEntries.push({ name: npName, data: npXlsxBytes });
            }
          }
        }
      } else if (category === 'notes') {
        const n = noteById.get(entityId);
        if (!n) continue;
        const cli = cliById.get(n.clientId) ?? internalClient;
        const linkedInv = invoices.find((i) => i.id === n.invoiceId);
        const html = buildEnterpriseCreditDebitNotePdfHtml({
          note: n,
          linkedInvoice: linkedInv,
          client: cli,
          agency: getClientBillingOffice(n.clientId),
        });
        if (opts.mode === 'print_html') {
          htmlDocs.push(html);
        } else {
          const pdfBytes = await buildBrandedPdfBytes({
            title: `${n.type === 'CN' ? 'CREDIT NOTE' : 'DEBIT NOTE'} — ${n.noteNo}`,
            subtitle: `${n.clientName} • Issue Date ${n.issueDate}`,
            metaRows: [
              ['Note No', n.noteNo],
              ['Total Amount', `Rs.${n.totalAmount.toLocaleString('en-IN')}`],
            ],
            bodyText: htmlToCleanPlainText(html),
            agency: getClientBillingOffice(n.clientId),
            footerRef: `Note: ${n.noteNo}`,
          });
          const fname = dedupeName(
            buildNoteFilename({ noteNo: n.noteNo, type: n.type, dateOrMonth: n.issueDate, ext: 'pdf' })
          );
          pdfEntries.push({ name: fname, data: pdfBytes });
        }
      } else if (category === 'advisors') {
        const adv = advById.get(entityId);
        if (!adv) continue;
        const txt = buildConsultancyAgreementText(adv, agencyProfile);
        if (opts.mode === 'pdf_zip') {
          const pdfBytes = await buildBrandedPdfBytes({
            title: 'CONSULTANCY & RETAINER AGREEMENT',
            subtitle: `${adv.fullName} (${adv.empCode || adv.id})`,
            metaRows: [
              ['Advisor', `${adv.fullName} (${adv.empCode || adv.id})`],
              ['Client / Scope', adv.clientName || 'Internal Advisory'],
            ],
            bodyText: txt,
            agency: agencyProfile,
            footerRef: `Advisor Ref: ${adv.empCode || adv.id}`,
          });
          const fname = dedupeName(
            buildAdvisorDocFilename({ docShort: 'Agr', empCode: adv.empCode || adv.id, fullName: adv.fullName, ext: 'pdf' })
          );
          pdfEntries.push({ name: fname, data: pdfBytes });
        }
      }
    }

    return { pdfEntries, htmlDocs, skipped };
  };

  const exportUploadedDocsZip = async (explicitTargetIds?: string[], splitPerPerson = false): Promise<void> => {
    const targetIds =
      explicitTargetIds && explicitTargetIds.length > 0
        ? explicitTargetIds
        : activeSelection.length > 0
        ? activeSelection
        : rows.map((r) => r.id);

    if (targetIds.length === 0) {
      toast('No Uploaded Documents Found', 'No workforce members with uploaded vault documents match your filters.', 'warning');
      return;
    }

    setBusyZip(true);
    setZipProgress({ done: 0, total: targetIds.length });
    try {
      const ascById = new Map(resolvedAssociates.map((a) => [a.id, a]));
      const coreById = new Map(coreResolved.map((s) => [s.id, s]));
      const advById = new Map(advisors.map((a) => [a.id, a]));
      const csvEsc = (v: string | number): string => `"${String(v ?? '').replace(/"/g, '""')}"`;

      const singleMode = targetIds.length === 1;
      const masterEntries: ZipBinaryEntry[] = [];
      const manifestRows: string[] = [
        'Member ID,Member Name,Workforce Type,Client / Dept,Document Type,File Name,Status,Uploaded At,Size',
      ];
      let totalFilesExported = 0;
      let exportedMembers = 0;
      let singleMemberZipName = '';

      for (let i = 0; i < targetIds.length; i += 1) {
        setZipProgress({ done: i + 1, total: targetIds.length });
        const [prefix, entityId] = targetIds[i].split(':');
        const member =
          prefix === 'core'
            ? coreById.get(entityId)
            : prefix === 'adv'
            ? advById.get(entityId)
            : ascById.get(entityId);
        if (!member) continue;

        const idCode = member.empCode || member.applicationRef || member.id;
        const scopeText = prefix === 'core' ? 'Core Team' : prefix === 'adv' ? 'Advisor' : 'Associate';
        const clientOrDept =
          prefix === 'core'
            ? member.department || 'Core Team'
            : member.clientName || (prefix === 'adv' ? 'Internal Advisory' : '');

        const filesWithBytes = await listVaultDocumentsWithBytes(member.id, {
          verifiedOnly: vaultVerifiedOnly,
          docKeyFilter: vaultDocTypeFilter,
        });
        if (filesWithBytes.length === 0) continue;

        exportedMembers += 1;
        const folderStem = buildWorkforceDocsZipFilename(idCode, member.fullName, false);
        const personZipName = buildWorkforceDocsZipFilename(idCode, member.fullName, true);
        if (singleMode) singleMemberZipName = personZipName;

        const personEntries: ZipBinaryEntry[] = [];
        const usedNames = new Set<string>();

        filesWithBytes.forEach((doc) => {
          const docLabel = getVaultDocLabel(doc);
          const cleanLabel = docLabel
            .replace(/[^a-zA-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 40);
          const rawExt = doc.fileName.includes('.') ? doc.fileName.slice(doc.fileName.lastIndexOf('.')) : '';
          let fileEntryName = `${cleanLabel || 'Document'}_${doc.fileName.replace(/[^a-zA-Z0-9._-]+/g, '_')}`;
          if (!fileEntryName.endsWith(rawExt) && rawExt) fileEntryName += rawExt;
          let uniqName = fileEntryName;
          let n = 2;
          while (usedNames.has(uniqName.toLowerCase())) {
            const dot = fileEntryName.lastIndexOf('.');
            uniqName =
              dot > 0
                ? `${fileEntryName.slice(0, dot)}_${n}${fileEntryName.slice(dot)}`
                : `${fileEntryName}_${n}`;
            n += 1;
          }
          usedNames.add(uniqName.toLowerCase());

          const rowCsv = [
            idCode,
            member.fullName,
            scopeText,
            clientOrDept,
            docLabel,
            doc.fileName,
            doc.status,
            doc.uploadedAt,
            formatFileSize(doc.sizeBytes),
          ]
            .map(csvEsc)
            .join(',');
          manifestRows.push(rowCsv);

          if (splitPerPerson || singleMode) {
            personEntries.push({ name: uniqName, data: doc.bytes });
          } else {
            masterEntries.push({ name: `${folderStem}/${uniqName}`, data: doc.bytes });
          }
          totalFilesExported += 1;
        });

        if (splitPerPerson || singleMode) {
          const personManifest = [manifestRows[0], ...manifestRows.slice(-filesWithBytes.length)].join('\r\n');
          personEntries.unshift({
            name: '00_Document_Manifest.csv',
            data: new TextEncoder().encode(personManifest),
          });
          downloadBulkBinaryZip(personZipName, personEntries);
          if (splitPerPerson && i < targetIds.length - 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 180));
          }
        }
      }

      if (totalFilesExported === 0) {
        toast('No Vault Files Available', 'Selected members have no stored files matching your current filter.', 'warning');
        return;
      }

      if (!splitPerPerson && !singleMode) {
        masterEntries.unshift({
          name: '00_Workforce_Uploaded_Docs_Manifest.csv',
          data: new TextEncoder().encode(manifestRows.join('\r\n')),
        });
        const bulkZipName = buildBulkZipFilename('Workforce_Uploaded_Docs', activeCycle);
        downloadBulkBinaryZip(bulkZipName, masterEntries);
        logAudit(
          activeUser.fullName,
          `Exported Bulk Workforce Uploaded Docs ZIP (${bulkZipName} — ${exportedMembers} member folder(s), ${totalFilesExported} file(s)${vaultVerifiedOnly ? ', Verified Only' : ''})`
        );
        toast(
          'Bulk Uploaded Docs Downloaded',
          `Packaged ${totalFilesExported} file(s) across ${exportedMembers} member folder(s) (<id>_<name>_docs/) into ${bulkZipName}.`
        );
      } else {
        logAudit(
          activeUser.fullName,
          singleMode
            ? `Exported Workforce Uploaded Docs ZIP (${singleMemberZipName} — ${totalFilesExported} file(s))`
            : `Exported ${exportedMembers} individual <id>_<name>_docs.zip archive(s) (${totalFilesExported} file(s))`
        );
        toast(
          singleMode ? `Downloaded ${singleMemberZipName}` : `Downloaded ${exportedMembers} Individual ZIP(s)`,
          singleMode
            ? `Bundled ${totalFilesExported} uploaded document(s) + manifest CSV.`
            : `Exported ${exportedMembers} individual <id>_<name>_docs.zip files (${totalFilesExported} total files).`
        );
      }
    } finally {
      setBusyZip(false);
      setZipProgress(null);
    }
  };

  const handleBulkPdfZip = async (forceAllStaffDrafts = false): Promise<void> => {
    if (category === 'uploaded_docs') {
      await exportUploadedDocsZip();
      return;
    }
    setBusyZip(true);
    try {
      const { pdfEntries, skipped } = await generateBulkPayload({
        mode: 'pdf_zip',
        forceAllStaffDrafts,
      });
      if (pdfEntries.length === 0) {
        toast(
          'No Eligible PDFs Found',
          category === 'letters' && !forceAllStaffDrafts
            ? 'No issued letters matched your filter. Use "Bulk Issue Letters" first or switch to the secondary Drafts option.'
            : 'No eligible documents matched your filters/selection.',
          'warning'
        );
        return;
      }
      const label =
        category === 'letters' && selectedLetterKeys.length === 1
          ? `${selectedLetterKeys[0]}${forceAllStaffDrafts ? '_AllDrafts' : ''}`
          : category;
      const zipName = buildBulkZipFilename(label, activeCycle);
      downloadBulkBinaryZip(zipName, pdfEntries);
      logAudit(
        activeUser.fullName,
        `Downloaded Bulk PDF ZIP (${zipName}, ${pdfEntries.length} PDF files, ${skipped} skipped)`
      );
      toast(
        'Bulk PDF ZIP Downloaded',
        `Bundled ${pdfEntries.length} real .pdf file(s) into ${zipName}${skipped > 0 ? ` (${skipped} skipped)` : ''}.`
      );
    } finally {
      setBusyZip(false);
      setZipProgress(null);
    }
  };

  const handleBulkPrintPdf = async (): Promise<void> => {
    const { htmlDocs, skipped } = await generateBulkPayload({ mode: 'print_html' });
    if (htmlDocs.length === 0) {
      toast('No Printable Documents', 'No matching issued/eligible documents found for print.', 'warning');
      return;
    }
    const title = `Bulk_${category}_${activeCycle.replace(/\s+/g, '_')}`;
    openBrandedPrintWindow(combineHtmlDocsForPrint(title, htmlDocs));
    logAudit(activeUser.fullName, `Opened Bulk A4 Print/PDF Bundle (${category}, ${htmlDocs.length} docs)`);
    toast(
      'Bulk Print / PDF Ready',
      `Opened ${htmlDocs.length} document(s) in combined A4 print window${skipped > 0 ? ` (${skipped} skipped)` : ''}.`
    );
  };

  // Bulk Issue Letters Handler (Associates + Core Team)
  const executeBulkIssueLetters = (): void => {
    const targetIds = activeSelection.length > 0 ? activeSelection : rows.map((r) => r.id);
    const ascById = new Map(resolvedAssociates.map((a) => [a.id, a]));
    const coreById = new Map(coreResolved.map((s) => [s.id, s]));
    const stamp = `${activeUser.fullName} (${activeUser.role})`;
    const today = getTodayIso();

    let issuedCount = 0;
    let skippedCount = 0;
    const newCoreReleases: InternalLetterRelease[] = [];

    targetIds.forEach((rawId) => {
      const [prefix, entityId] = rawId.split(':');
      const isCore = prefix === 'core';
      const member = isCore ? coreById.get(entityId) : ascById.get(entityId);
      if (!member) return;
      const office = isCore ? agencyProfile : getClientBillingOffice(member.clientId);

      selectedLetterKeys.forEach((lk) => {
        const isCustom = lk.startsWith('custom:');
        const customId = isCustom ? lk.slice('custom:'.length) : '';
        const ascCustomTpl = isCustom ? customLetterTemplates.find((c) => c.id === customId) : undefined;
        const coreCustomTpl = isCustom ? coreCustomLetters.find((c) => c.id === customId) : undefined;
        const stdKey = !isCustom ? (lk as LetterTemplateKey) : undefined;
        const meta = !isCustom
          ? isCore
            ? CORE_LETTER_META.find((m) => m.key === stdKey)
            : LETTER_META.find((m) => m.key === stdKey)
          : undefined;

        if (!isCustom && meta?.idPolicy === 'associate' && member.status === 'Pre-Joining') {
          skippedCount += 1;
          return;
        }
        if (lk === 'relieving' && member.status !== 'Exited') {
          skippedCount += 1;
          return;
        }

        const customBodyRaw = isCore
          ? coreCustomTpl?.body ?? ascCustomTpl?.bodyTemplate ?? ''
          : ascCustomTpl?.bodyTemplate ?? coreCustomTpl?.body ?? '';
        if (isCustom && !customBodyRaw) {
          skippedCount += 1;
          return;
        }

        const resolvedTitle = isCustom
          ? ascCustomTpl?.title || coreCustomTpl?.title || 'Custom Consent Letter'
          : meta?.title || lk;
        const resolvedSub = isCustom
          ? ascCustomTpl?.subtitle || coreCustomTpl?.subtitle || 'Consent & Acknowledgement'
          : undefined;
        const reqConsent = isCustom
          ? Boolean(ascCustomTpl?.requiresConsent ?? coreCustomTpl?.requiresAcceptance ?? true)
          : Boolean(meta?.requiresAcceptanceBlock);

        if (!isCore) {
          const rendered = renderAutoFilledLetter(
            isCustom ? customBodyRaw : letterTemplates[stdKey!],
            member,
            clients,
            fnfs,
            activeCycle,
            minWagesConfig.table,
            office
          );
          issueOrReissueLetter({
            associateId: member.id,
            empCodeOrRef: member.empCode || member.applicationRef || member.id,
            associateName: member.fullName,
            clientId: member.clientId,
            clientName: member.clientName,
            letterKey: lk,
            letterTitle: resolvedTitle,
            customSubtitle: resolvedSub,
            requiresConsent: isCustom ? reqConsent : undefined,
            issuedBy: stamp,
            issuedText: rendered,
            note: bulkIssueNote.trim() || `Bulk issued (${activeCycle})`,
            mode: isRepeatableLetter(lk) ? bulkIssueMode : 'revise',
          });
          issuedCount += 1;
        } else {
          const rendered = renderCoreTeamLetter({
            template: isCustom
              ? customBodyRaw
              : coreLetterTemplates[stdKey!] ?? CORE_DEFAULT_LETTER_TEMPLATES[stdKey!] ?? '',
            member,
            fnfs,
            cycle: activeCycle,
            minWagesTable: minWagesConfig.table,
            agency: office,
          });
          const existing = coreReleases.filter((r) => r.staffId === member.id && r.letterKey === lk);
          const maxOcc = existing.reduce((mx, r) => Math.max(mx, r.occurrenceNo || 1), 0);
          const maxVer = existing.reduce((mx, r) => Math.max(mx, r.version || 0), 0);
          const nextOcc = bulkIssueMode === 'new_issue' && maxOcc > 0 ? maxOcc + 1 : Math.max(1, maxOcc);
          const nextVer = bulkIssueMode === 'new_issue' && maxOcc > 0 ? 1 : maxVer + 1;
          newCoreReleases.push({
            id: `core-ltr-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            staffId: member.id,
            empCode: member.empCode || member.applicationRef || member.id,
            staffName: member.fullName,
            letterKey: lk,
            title: resolvedTitle,
            customSubtitle: resolvedSub,
            customCode: coreCustomTpl?.code,
            cycle: activeCycle,
            occurrenceNo: nextOcc,
            version: nextVer,
            status: 'Issued',
            issuedText: rendered,
            releasedOn: today,
            releasedBy: stamp,
            requiresAcceptance: reqConsent,
            associateNote: bulkIssueNote.trim() || undefined,
          });
          issuedCount += 1;
        }
      });
    });

    if (newCoreReleases.length > 0) {
      updateCoreBundle((prev) => ({
        ...prev,
        letterReleases: [...newCoreReleases, ...prev.letterReleases],
      }));
    }

    logAudit(
      activeUser.fullName,
      `Bulk-issued ${issuedCount} HR letter(s) across ${targetIds.length} staff (${selectedLetterKeys.join(', ')}; ${skippedCount} skipped)`
    );
    toast(
      'Bulk Letters Issued',
      `Issued ${issuedCount} letter(s) to ESS & Dispatch Ledger${skippedCount > 0 ? ` (${skippedCount} guarded/skipped)` : ''}.`
    );
    setBulkIssueModalOpen(false);
    setBulkIssueNote('');
  };

  const handleExportDispatchExcel = (): void => {
    const res = downloadDocumentDispatchExcel(unifiedDispatch, getTodayIso());
    logAudit(activeUser.fullName, `Exported 3-Sheet Document Dispatch Excel (${res.filename})`);
    toast(
      'Document Dispatch Register Exported',
      `Downloaded ${res.filename} (${res.summaryCount} person-doc summaries, ${res.instanceCount} instances).`
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Banner: 3-Sheet Document Dispatch, Instance & Version Excel Register */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div>
          <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4" /> Document Dispatch, Instance &amp; Version Register (3-Sheet Excel)
          </div>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Tracks every letter sent to Associates &amp; Core Team — exact person, document type, total instances (#1, #2...), total versions (v1, v2...), and full action history ({unifiedDispatch.length} logged records).
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportDispatchExcel}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4" /> Download Dispatch Register (.xlsx)
        </button>
      </div>

      {/* Category Switcher */}
      <div className={`rounded-2xl border p-4 space-y-4 ${card}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['letters', 'HR Letters'],
              ['uploaded_docs', `Uploaded Docs (Vault • ${vaultDocsMeta.length})`],
              ['payslips', `Payslips (${activeCycle})`],
              ['joining_kits', 'Joining Kits (5-Form)'],
              ['fnf_slips', 'F&F Slips'],
              ['invoices', 'Invoices & Proformas'],
              ['netpay_sheets', 'NetPay Sheets (.xlsx)'],
              ['notes', 'Credit / Debit Notes'],
              ['advisors', 'Advisor Agreements'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setCategory(k);
                setSelectedIds([]);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                category === k ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* HR Letters Scope Switcher (Issued Only Default vs All Staff Drafts Secondary) + Letter-Type Multi-Select */}
        {category === 'letters' && (
          <div className={`rounded-xl border p-3 space-y-3 ${bdr}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-inherit">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`text-[11px] font-bold ${muted}`}>Letter Scope:</span>
                <button
                  type="button"
                  onClick={() => {
                    setLetterScope('issued_only');
                    setSelectedIds([]);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    letterScope === 'issued_only'
                      ? 'bg-emerald-600 text-white shadow'
                      : `border ${bdr} ${muted}`
                  }`}
                >
                  Issued Letters Only (Default)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLetterScope('all_staff_drafts');
                    setSelectedIds([]);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    letterScope === 'all_staff_drafts'
                      ? 'bg-amber-600 text-white shadow'
                      : `border ${bdr} ${muted}`
                  }`}
                >
                  All Matching Staff (Incl. Unissued / Drafts)
                </button>
              </div>
              {canBulkIssue && (
                <button
                  type="button"
                  onClick={() => {
                    if (letterScope === 'issued_only' && rows.length === 0) {
                      setLetterScope('all_staff_drafts');
                    }
                    setBulkIssueModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-white shadow cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> Bulk Issue Letters
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-indigo-400">
                Select Letter Type(s) to Include ({selectedLetterKeys.length} selected)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedLetterKeys(allLetterOptions.map((o) => o.key))}
                  className="text-[11px] font-bold text-indigo-400 hover:underline cursor-pointer"
                >
                  Select All ({allLetterOptions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLetterKeys(['appointment'])}
                  className={`text-[11px] font-bold hover:underline cursor-pointer ${muted}`}
                >
                  Reset to Appointment
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allLetterOptions.map((opt) => {
                const active = selectedLetterKeys.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleLetterKey(opt.key)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                      active
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
                        : `${bdr} ${muted}`
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {opt.title}
                    {opt.isCustom ? ' (Custom)' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Uploaded Workforce Documents (Vault) Filter Strip */}
        {category === 'uploaded_docs' && (
          <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs ${bdr}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`text-[11px] font-bold ${muted}`}>Vault Status:</span>
              <button
                type="button"
                onClick={() => {
                  setVaultVerifiedOnly(false);
                  setSelectedIds([]);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  !vaultVerifiedOnly ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
                }`}
              >
                All Uploaded Files
              </button>
              <button
                type="button"
                onClick={() => {
                  setVaultVerifiedOnly(true);
                  setSelectedIds([]);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  vaultVerifiedOnly ? 'bg-emerald-600 text-white shadow' : `border ${bdr} ${muted}`
                }`}
              >
                Verified &amp; Locked Only
              </button>
              <select
                aria-label="Filter by Vault Document Type"
                value={vaultDocTypeFilter}
                onChange={(e) => {
                  setVaultDocTypeFilter(e.target.value);
                  setSelectedIds([]);
                }}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${inp}`}
              >
                <option value="ALL">All Document Types</option>
                {VAULT_DOC_CATALOG.map((cat) => (
                  <option key={cat.key} value={cat.key}>
                    {cat.label}
                  </option>
                ))}
                <option value="other">Other / Advisor Custom Docs</option>
              </select>
            </div>
            <span className={`text-[11px] ${muted}`}>
              ZIP Naming: <strong className="font-mono text-emerald-400">&lt;id&gt;_&lt;name&gt;_docs.zip</strong>
            </span>
          </div>
        )}

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Name, ID, Invoice No., or filename..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
            />
          </div>
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${inp}`}
          >
            <option value="ALL">All Clients / Entities</option>
            <option value="INTERNAL">Internal HQ (Core Team)</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${inp}`}
          >
            <option value="ALL">All Financial Years</option>
            {fyOptions.map((fy) => (
              <option key={fy} value={fy}>
                {fy}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            title="From Date"
            className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            title="To Date"
            className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
          />
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(category === 'letters' || category === 'uploaded_docs' || category === 'payslips' || category === 'joining_kits') ? (
              (category === 'uploaded_docs'
                ? (['ALL', 'Associate', 'Core Team', 'Advisor'] as const)
                : (['ALL', 'Associate', 'Core Team'] as const)
              ).map((wf) => (
                <button
                  key={wf}
                  type="button"
                  onClick={() => setWorkforceFilter(wf)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    workforceFilter === wf ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                  }`}
                >
                  {wf === 'ALL' ? 'All Workforce' : wf}
                </button>
              ))
            ) : (
              <span className={`text-[11px] font-mono ${muted}`}>
                {activeSelection.length > 0 ? `${activeSelection.length} selected` : `All ${rows.length} matching`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(category === 'invoices' || category === 'fnf_slips') && (
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 cursor-pointer mr-1">
                <input
                  type="checkbox"
                  checked={includeSupportingNetPay}
                  onChange={(e) => setIncludeSupportingNetPay(e.target.checked)}
                />
                <span>Bundle Supporting NetPay Excel (.xlsx)</span>
              </label>
            )}
            {(category === 'letters' || category === 'payslips' || category === 'joining_kits') && (
              <span className={`text-[11px] font-mono ${muted}`}>
                {activeSelection.length > 0 ? `${activeSelection.length} selected` : `All ${rows.length} shown`}
              </span>
            )}
            {category === 'uploaded_docs' && (activeSelection.length > 1 || (activeSelection.length === 0 && rows.length > 1)) && (
              <button
                type="button"
                onClick={() => void exportUploadedDocsZip(undefined, true)}
                disabled={busyZip}
                title="Download a separate <id>_<name>_docs.zip file for each selected person"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer ${bdr} text-emerald-400 hover:border-emerald-500`}
              >
                <Download className="w-3.5 h-3.5" /> Separate ZIP per Person
              </button>
            )}
            {category !== 'advisors' && category !== 'netpay_sheets' && category !== 'uploaded_docs' && (
              <button
                type="button"
                onClick={() => void handleBulkPrintPdf()}
                disabled={rows.length === 0 || busyZip}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
              >
                <Printer className="w-3.5 h-3.5 text-indigo-400" /> Combined Print / PDF
              </button>
            )}
            {category === 'letters' && letterScope === 'issued_only' && (
              <button
                type="button"
                onClick={() => void handleBulkPdfZip(true)}
                disabled={busyZip}
                title="Secondary option: generate draft PDFs for all matching staff even if not issued yet"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-40 cursor-pointer ${bdr} ${muted} hover:text-amber-400`}
              >
                <Download className="w-3.5 h-3.5 text-amber-400" /> Draft ZIP (All Staff)
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleBulkPdfZip(false)}
              disabled={rows.length === 0 || busyZip}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-4 py-1.5 text-xs font-bold text-white shadow cursor-pointer"
            >
              {busyZip ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {zipProgress && zipProgress.total > 0
                    ? `Building PDFs (${zipProgress.done}/${zipProgress.total})...`
                    : 'Building PDFs...'}
                </>
              ) : (
                <>
                  <FolderArchive className="w-3.5 h-3.5" />
                  {category === 'uploaded_docs'
                    ? activeSelection.length === 1 || (activeSelection.length === 0 && rows.length === 1)
                      ? 'Download <id>_<name>_docs.zip'
                      : 'Download Master Docs ZIP (.zip)'
                    : category === 'netpay_sheets'
                    ? 'Download NetPay Excel ZIP (.zip)'
                    : category === 'letters' && letterScope === 'issued_only'
                    ? 'Download Issued PDFs (.zip)'
                    : 'Download Bulk ZIP (.zip)'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Selectable Table */}
        <div className={`rounded-xl border overflow-hidden ${bdr}`}>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left text-xs">
              <thead className={`border-b text-[11px] uppercase ${bdr} ${muted}`}>
                <tr>
                  <th className="px-3 py-2.5 w-9">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(allSelected ? [] : rows.map((r) => r.id))}
                      className="cursor-pointer"
                      aria-label="Toggle Select All"
                    >
                      {allSelected ? (
                        <CheckSquare className="w-4 h-4 text-indigo-400" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Record</th>
                  <th className="px-3 py-2.5">Scope</th>
                  <th className="px-3 py-2.5">Date / Cycle</th>
                  <th className="px-3 py-2.5">FY</th>
                  <th className="px-3 py-2.5">Output Filename</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`px-4 py-8 text-center ${muted}`}>
                      <FileText className="w-6 h-6 mx-auto mb-1.5 opacity-40" />
                      {category === 'uploaded_docs'
                        ? 'No uploaded Document Vault files match your current filters. Upload KYC/Agreement files in Associate 360°, Core Team, Advisors, or ESS.'
                        : category === 'letters' && letterScope === 'issued_only'
                        ? 'No issued letters match the selected letter type(s) & filters. Click "Bulk Issue Letters" or switch to "All Matching Staff (Drafts)".'
                        : 'No matching documents for the selected filters.'}
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const checked = activeSelection.includes(r.id);
                    return (
                      <tr
                        key={r.id}
                        onClick={() =>
                          setSelectedIds((prev) =>
                            prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                          )
                        }
                        className={`cursor-pointer ${dark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}`}
                      >
                        <td className="px-3 py-2">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-indigo-400" />
                          ) : (
                            <Square className={`w-4 h-4 ${muted}`} />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-bold flex flex-wrap items-center gap-1.5">
                            <span>{r.title}</span>
                            {r.issuedBadge && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  r.issuedBadge.includes('Issued')
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {r.issuedBadge}
                              </span>
                            )}
                          </div>
                          <div className={`text-[10px] ${muted}`}>{r.subtitle}</div>
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-400">
                            {r.scope}
                          </span>
                        </td>
                        <td className={`px-3 py-2 font-mono text-[11px] ${muted}`}>{r.dateOrCycle}</td>
                        <td className={`px-3 py-2 font-mono text-[11px] ${muted}`}>{r.fy}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-emerald-400">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate">{r.filenamePreview}</span>
                            {category === 'uploaded_docs' && (
                              <button
                                type="button"
                                disabled={busyZip}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void exportUploadedDocsZip([r.id], true);
                                }}
                                title={`Download ${r.filenamePreview}`}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-sans text-[10px] font-bold cursor-pointer shrink-0 ${bdr} text-indigo-400 hover:border-indigo-500`}
                              >
                                <Download className="w-3 h-3" /> ZIP
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Bulk Issue Letters Confirmation Modal */}
      {bulkIssueModalOpen && (
        <Modal
          title="Bulk Issue HR Letters to ESS & Dispatch Ledger"
          subtitle={`Selected Letter Types: ${selectedLetterKeys.join(', ')} • Target Staff: ${activeSelection.length > 0 ? activeSelection.length : rows.length}`}
          onClose={() => setBulkIssueModalOpen(false)}
          dark={dark}
          maxW="max-w-lg"
        >
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-amber-300">Automatic Lifecycle Guardrails Active</div>
                <p className={`text-[11px] ${muted}`}>
                  Pre-Joining staff are automatically skipped for post-joining letters, and Active staff are automatically skipped for Relieving Letters. All issued records are stamped into ESS and the 3-Sheet Excel Dispatch Register.
                </p>
              </div>
            </div>

            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>
                Repeatable Letter Mode (Extension / Appraisal / Transfer / Warning / Show-Cause)
              </label>
              <select
                value={bulkIssueMode}
                onChange={(e) => setBulkIssueMode(e.target.value as 'revise' | 'new_issue')}
                className={`w-full rounded-xl border px-3 py-2 text-xs font-bold ${inp}`}
              >
                <option value="revise">Issue First Time / Revise Latest Version (v1 → v2)</option>
                <option value="new_issue">Issue Brand-New Instance (#2, #3... keeps #1 intact)</option>
              </select>
            </div>

            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>
                Dispatch Note / Audit Remark (Optional)
              </label>
              <input
                value={bulkIssueNote}
                onChange={(e) => setBulkIssueNote(e.target.value)}
                placeholder="e.g. Annual Appraisal Rollout Dec 2026"
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBulkIssueModalOpen(false)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rows.length === 0 && activeSelection.length === 0}
                onClick={executeBulkIssueLetters}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-2 font-bold text-white shadow cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Confirm Bulk Issue
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};