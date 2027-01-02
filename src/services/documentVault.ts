import { notifyAuxStoreChanged } from './auxiliaryStore';
import type { RejectedVaultArchiveEntry } from '../types/contracts.types';
import { validateUploadFile } from '../utils/hygiene';
import { activeDataAdapter } from './httpApiAdapter';
import { storageRepo } from './storageRepository';
export const VAULT_REJECTIONS_KEY = 'apxio_vault_rejections_v1';
export interface VaultRejectionNotice {
  docKey: VaultDocKey;
  customTitle?: string;
  reason: string;
  rejectedAt: string;
  rejectedBy?: string;
  rejectedHistory?: RejectedVaultArchiveEntry[];
}
const readAllVaultRejections = (): Record<string, Record<string, VaultRejectionNotice>> => {
  const parsed = storageRepo.getJson<Record<string, Record<string, VaultRejectionNotice>>>(
    VAULT_REJECTIONS_KEY,
    {}
  );
  return parsed && typeof parsed === 'object' ? parsed : {};
};
const writeAllVaultRejections = (map: Record<string, Record<string, VaultRejectionNotice>>): void => {
  storageRepo.setJson(VAULT_REJECTIONS_KEY, map);
};
export const readVaultRejections = (associateId: string): Record<string, VaultRejectionNotice> => {
  return readAllVaultRejections()[associateId] ?? {};
};
export const clearVaultRejection = (associateId: string, docKey: VaultDocKey): void => {
  const all = readAllVaultRejections();
  if (!all[associateId]?.[docKey]) return;
  const nextForAsc = { ...all[associateId] };
  delete nextForAsc[docKey];
  all[associateId] = nextForAsc;
  writeAllVaultRejections(all);
  notifyAuxStoreChanged('vault');
};
export type StandardVaultDocKey =
  | 'panCard'
  | 'aadhaar'
  | 'cancelledCheque'
  | 'educationCert'
  | 'photo'
  | 'prevRelieving';
export type VaultDocKey = StandardVaultDocKey | `other:${string}`;
export interface VaultDocumentMeta {
  id: string;
  associateId: string;
  docKey: VaultDocKey;
  customTitle?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  status: 'In Review' | 'Submitted' | 'Verified' | 'Rejected';
  rejectReason?: string;
}
interface StoredVaultRecord extends VaultDocumentMeta {
  blob?: Blob;
}
export const hasVaultFile = (doc?: Pick<VaultDocumentMeta, 'fileName' | 'sizeBytes'> | null): boolean =>
  Boolean(doc && doc.sizeBytes > 0 && doc.fileName.trim().length > 0);
export const VAULT_DOC_CATALOG: {
  key: StandardVaultDocKey;
  label: string;
  mandatory: boolean;
  hint: string;
}[] = [
  { key: 'panCard', label: 'PAN Card Copy', mandatory: true, hint: 'PDF/JPG copy of PAN' },
  { key: 'aadhaar', label: 'Masked Aadhaar (DPDP Safe)', mandatory: true, hint: 'Front & back masked copy' },
  { key: 'cancelledCheque', label: 'Cancelled Cheque / Passbook', mandatory: true, hint: 'Shows account number & IFSC' },
  { key: 'educationCert', label: 'Highest Qualification Cert.', mandatory: false, hint: 'Degree / Diploma certificate' },
  { key: 'photo', label: 'Passport Size Photo', mandatory: false, hint: 'For Apxio & Client ID card' },
  { key: 'prevRelieving', label: 'Previous Relieving / Payslips', mandatory: false, hint: 'For lateral / transfer hires' },
];
const DB_NAME = 'apxio_document_vault_db';
const DB_VERSION = 3;
const STORE_NAME = 'associate_documents';
const RECEIPT_STORE_NAME = 'claim_receipts';
const TAX_PROOF_STORE_NAME = 'tax_proofs';
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const openVaultDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_associate', 'associateId', { unique: false });
      }
      if (!db.objectStoreNames.contains(RECEIPT_STORE_NAME)) {
        db.createObjectStore(RECEIPT_STORE_NAME, { keyPath: 'claimId' });
      }
      if (!db.objectStoreNames.contains(TAX_PROOF_STORE_NAME)) {
        const tpStore = db.createObjectStore(TAX_PROOF_STORE_NAME, { keyPath: 'proofId' });
        tpStore.createIndex('by_associate', 'associateId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open Document Vault DB'));
  });
export const isOtherDocKey = (docKey: VaultDocKey): boolean => docKey.startsWith('other:');
export const makeOtherDocKey = (docName: string): VaultDocKey => {
  const slug =
    docName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 32) || 'doc';
  return `other:${Date.now()}_${slug}`;
};
export const getVaultDocLabel = (doc: Pick<VaultDocumentMeta, 'docKey' | 'customTitle'>): string => {
  if (doc.customTitle?.trim()) return doc.customTitle.trim();
  const std = VAULT_DOC_CATALOG.find((c) => c.key === doc.docKey);
  if (std) return std.label;
  return doc.docKey.replace(/^other:\d+_?/, '').replace(/_/g, ' ') || 'Other Document';
};
export const saveVaultDocument = async (
  associateId: string,
  docKey: VaultDocKey,
  file: File,
  customTitle?: string
): Promise<VaultDocumentMeta> => {
  const check = await validateUploadFile(file, MAX_UPLOAD_BYTES);
  if (!check.valid) {
    throw new Error(check.error ?? 'Invalid file upload.');
  }
  if (isOtherDocKey(docKey) && !customTitle?.trim()) {
    throw new Error('Enter a document name before uploading.');
  }
  if (activeDataAdapter.driver === 'http') {
    const presign = await activeDataAdapter.presignUpload({
      entityId: associateId,
      docKey,
      mimeType: check.detectedMime || file.type || 'application/octet-stream',
      sizeBytes: file.size,
    });
    if (presign.ok) {
      await fetch(presign.data.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': check.detectedMime || file.type || 'application/octet-stream' },
        body: file,
      }).catch(() => {
        // Cloud upload best-effort; local IndexedDB copy remains available as offline fallback
      });
    }
  }
  const db = await openVaultDb();
  const id = `${associateId}::${docKey}`;
  const record: StoredVaultRecord = {
    id,
    associateId,
    docKey,
    ...(customTitle?.trim() ? { customTitle: customTitle.trim() } : {}),
    fileName: check.sanitizedName,
    mimeType: check.detectedMime || file.type || 'application/octet-stream',
    sizeBytes: file.size,
    uploadedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    status: 'In Review',
    blob: file,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store document'));
  });
  clearVaultRejection(associateId, docKey);
  notifyAuxStoreChanged('vault');
  const { blob: _ignored, ...meta } = record;
  return meta;
};
export const listVaultDocuments = async (associateId: string): Promise<VaultDocumentMeta[]> => {
  try {
    const db = await openVaultDb();
    return await new Promise<VaultDocumentMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_associate');
      const req = idx.getAll(IDBKeyRange.only(associateId));
      req.onsuccess = () => {
        const rows = (req.result as StoredVaultRecord[]).map(({ blob: _b, ...meta }) => meta);
        resolve(rows);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read documents'));
    });
  } catch {
    return [];
  }
};
export const getVaultDocumentObjectUrl = async (
  associateId: string,
  docKey: VaultDocKey
): Promise<string | null> => {
  try {
    const db = await openVaultDb();
    if (!db.objectStoreNames.contains(STORE_NAME)) return null;
    const id = `${associateId}::${docKey}`;
    const rec = await new Promise<StoredVaultRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as StoredVaultRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!rec?.blob) return null;
    return URL.createObjectURL(rec.blob);
  } catch {
    return null;
  }
};
export const openVaultDocumentPreview = async (
  associateId: string,
  docKey: VaultDocKey
): Promise<boolean> => {
  const url = await getVaultDocumentObjectUrl(associateId, docKey);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
};
export const updateVaultDocumentStatus = async (
  associateId: string,
  docKey: VaultDocKey,
  status: VaultDocumentMeta['status'],
  rejectReason?: string,
  rejectedBy?: string
): Promise<VaultDocumentMeta | null> => {
  const db = await openVaultDb();
  const id = `${associateId}::${docKey}`;
  const existing = await new Promise<StoredVaultRecord | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result as StoredVaultRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!existing) return null;
  if (status === 'Rejected') {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete rejected document'));
    });
    const reason = rejectReason?.trim() || 'Rejected by HR — please upload a clear copy';
    const allRej = readAllVaultRejections();
    const prevNotice = allRej[associateId]?.[docKey];
    const prevHistory = prevNotice?.rejectedHistory ?? [];
    const rejectedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const actorLabel = rejectedBy?.trim() || 'HR / Super Admin';
    const archiveEntry: RejectedVaultArchiveEntry = {
      version: prevHistory.length + 1,
      fileName: existing.fileName,
      mimeType: existing.mimeType,
      sizeBytes: existing.sizeBytes,
      uploadedAt: existing.uploadedAt,
      rejectedAt,
      rejectedBy: actorLabel,
      reason,
    };
    allRej[associateId] = {
      ...(allRej[associateId] ?? {}),
      [docKey]: {
        docKey,
        ...(existing.customTitle ? { customTitle: existing.customTitle } : {}),
        reason,
        rejectedAt,
        rejectedBy: actorLabel,
        rejectedHistory: [archiveEntry, ...prevHistory].slice(0, 20),
      },
    };
    writeAllVaultRejections(allRej);
    notifyAuxStoreChanged('vault');
    return {
      id: existing.id,
      associateId: existing.associateId,
      docKey: existing.docKey,
      ...(existing.customTitle ? { customTitle: existing.customTitle } : {}),
      fileName: '',
      mimeType: '',
      sizeBytes: 0,
      uploadedAt: existing.uploadedAt,
      status: 'Rejected',
      rejectReason: reason,
    };
  }
  if (status === 'Verified' && (!existing.blob || existing.sizeBytes <= 0)) {
    return null;
  }
  const updated: StoredVaultRecord = {
    ...existing,
    status,
    rejectReason: undefined,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update document status'));
  });
  clearVaultRejection(associateId, docKey);
  notifyAuxStoreChanged('vault');
  const { blob: _ignored, ...meta } = updated;
  return meta;
};
export const deleteVaultDocument = async (
  associateId: string,
  docKey: VaultDocKey
): Promise<void> => {
  const db = await openVaultDb();
  const id = `${associateId}::${docKey}`;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  clearVaultRejection(associateId, docKey);
  notifyAuxStoreChanged('vault');
};
export interface ClaimReceiptMeta {
  claimId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}
interface StoredReceiptRecord extends ClaimReceiptMeta {
  blob: Blob;
}
export const saveClaimReceipt = async (
  claimId: string,
  file: File
): Promise<ClaimReceiptMeta> => {
  const check = await validateUploadFile(file, MAX_UPLOAD_BYTES);
  if (!check.valid) {
    throw new Error(check.error ?? 'Invalid receipt file upload.');
  }
  const db = await openVaultDb();
  const record: StoredReceiptRecord = {
    claimId,
    fileName: check.sanitizedName,
    mimeType: check.detectedMime || file.type || 'application/octet-stream',
    sizeBytes: file.size,
    uploadedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    blob: file,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(RECEIPT_STORE_NAME, 'readwrite');
    tx.objectStore(RECEIPT_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store receipt'));
  });
  const { blob: _ignored, ...meta } = record;
  return meta;
};
export const listAllClaimReceiptMeta = async (): Promise<Record<string, ClaimReceiptMeta>> => {
  try {
    const db = await openVaultDb();
    return await new Promise<Record<string, ClaimReceiptMeta>>((resolve, reject) => {
      const tx = db.transaction(RECEIPT_STORE_NAME, 'readonly');
      const req = tx.objectStore(RECEIPT_STORE_NAME).getAll();
      req.onsuccess = () => {
        const out: Record<string, ClaimReceiptMeta> = {};
        (req.result as StoredReceiptRecord[]).forEach(({ blob: _b, ...meta }) => {
          out[meta.claimId] = meta;
        });
        resolve(out);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return {};
  }
};
export const openClaimReceiptPreview = async (claimId: string): Promise<boolean> => {
  const db = await openVaultDb();
  const rec = await new Promise<StoredReceiptRecord | undefined>((resolve, reject) => {
    const tx = db.transaction(RECEIPT_STORE_NAME, 'readonly');
    const req = tx.objectStore(RECEIPT_STORE_NAME).get(claimId);
    req.onsuccess = () => resolve(req.result as StoredReceiptRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!rec?.blob) return false;
  const url = URL.createObjectURL(rec.blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
};
export const deleteClaimReceipt = async (claimId: string): Promise<void> => {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(RECEIPT_STORE_NAME, 'readwrite');
    tx.objectStore(RECEIPT_STORE_NAME).delete(claimId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};
interface StoredTaxProofBlob {
  proofId: string;
  associateId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  blob: Blob;
}
export const saveTaxProofFile = async (
  proofId: string,
  associateId: string,
  file: File
): Promise<{ fileName: string; mimeType: string; sizeBytes: number; uploadedAt: string }> => {
  const check = await validateUploadFile(file, MAX_UPLOAD_BYTES);
  if (!check.valid) {
    throw new Error(check.error ?? 'Invalid tax proof file upload.');
  }
  const db = await openVaultDb();
  const record: StoredTaxProofBlob = {
    proofId,
    associateId,
    fileName: check.sanitizedName,
    mimeType: check.detectedMime || file.type || 'application/octet-stream',
    sizeBytes: file.size,
    uploadedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    blob: file,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(TAX_PROOF_STORE_NAME, 'readwrite');
    tx.objectStore(TAX_PROOF_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store tax proof'));
  });
  return {
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    uploadedAt: record.uploadedAt,
  };
};
export const openTaxProofPreview = async (proofId: string): Promise<boolean> => {
  const db = await openVaultDb();
  const rec = await new Promise<StoredTaxProofBlob | undefined>((resolve, reject) => {
    const tx = db.transaction(TAX_PROOF_STORE_NAME, 'readonly');
    const req = tx.objectStore(TAX_PROOF_STORE_NAME).get(proofId);
    req.onsuccess = () => resolve(req.result as StoredTaxProofBlob | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!rec?.blob) return false;
  const url = URL.createObjectURL(rec.blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
};
export const deleteTaxProofFile = async (proofId: string): Promise<void> => {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(TAX_PROOF_STORE_NAME, 'readwrite');
    tx.objectStore(TAX_PROOF_STORE_NAME).delete(proofId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};
export const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export interface VaultDocumentWithBytes extends VaultDocumentMeta {
  bytes: Uint8Array;
}

/**
 * Sanitizes an employee/associate/advisor ID and full name into the exact
 * required ZIP / folder naming convention: `<id>_<name>_docs.zip`.
 */
export const buildWorkforceDocsZipFilename = (
  empCodeOrId: string,
  fullName: string,
  includeZipExt = true
): string => {
  const cleanPart = (raw: string, fallback: string): string => {
    const cleaned = raw
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return cleaned || fallback;
  };
  const safeId = cleanPart(empCodeOrId, 'ID');
  const safeName = cleanPart(fullName, 'Member');
  return `${safeId}_${safeName}_docs${includeZipExt ? '.zip' : ''}`;
};

/**
 * Reads metadata for ALL uploaded workforce vault documents across Associates,
 * Core Team, and Advisors in one IndexedDB query (without loading binary blobs).
 */
export const listAllVaultDocumentsMeta = async (): Promise<VaultDocumentMeta[]> => {
  try {
    const db = await openVaultDb();
    if (!db.objectStoreNames.contains(STORE_NAME)) return [];
    return await new Promise<VaultDocumentMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredVaultRecord[])
          .filter((r) => hasVaultFile(r))
          .map(({ blob: _b, ...meta }) => meta);
        resolve(rows);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to list all vault documents'));
    });
  } catch {
    return [];
  }
};

/**
 * Reads uploaded vault files WITH binary Uint8Array bytes for a specific member,
 * ready for bulk ZIP packaging.
 */
export const listVaultDocumentsWithBytes = async (
  associateId: string,
  options?: { verifiedOnly?: boolean; docKeyFilter?: string }
): Promise<VaultDocumentWithBytes[]> => {
  try {
    const db = await openVaultDb();
    if (!db.objectStoreNames.contains(STORE_NAME)) return [];
    const records = await new Promise<StoredVaultRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_associate');
      const req = idx.getAll(IDBKeyRange.only(associateId));
      req.onsuccess = () => resolve(req.result as StoredVaultRecord[]);
      req.onerror = () => reject(req.error ?? new Error('Failed to read member vault blobs'));
    });

    const filtered = records.filter((rec) => {
      if (!rec.blob || !hasVaultFile(rec)) return false;
      if (options?.verifiedOnly && rec.status !== 'Verified') return false;
      if (options?.docKeyFilter && options.docKeyFilter !== 'ALL') {
        if (options.docKeyFilter === 'other') {
          if (!isOtherDocKey(rec.docKey)) return false;
        } else if (rec.docKey !== options.docKeyFilter) {
          return false;
        }
      }
      return true;
    });

    const out: VaultDocumentWithBytes[] = [];
    for (const rec of filtered) {
      if (!rec.blob) continue;
      const buf = await rec.blob.arrayBuffer();
      const { blob: _ignored, ...meta } = rec;
      out.push({
        ...meta,
        bytes: new Uint8Array(buf),
      });
    }
    return out;
  } catch {
    return [];
  }
};
