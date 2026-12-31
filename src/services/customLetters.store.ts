// ============================================================================
// Apxio HRMS — Reusable Custom / Other Consent Letters & .docx/.txt Extractor
// Persisted in `apxio_custom_letter_templates_v1` (auto-bundled in JSON Backup).
// Supports Word (.docx) extraction preserving **bold**, *italic*, __underline__
// and | table | blocks using native browser DecompressionStream + DOMParser.
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const CUSTOM_LETTERS_KEY = 'apxio_custom_letter_templates_v1';

export interface CustomLetterTemplate {
  id: string; // e.g. 'salary_reduction_consent_1735...'
  title: string; // e.g. 'Salary Reduction Consent Letter'
  subtitle: string; // e.g. 'Associate Consent & Acknowledgement'
  bodyTemplate: string; // supports {{MERGE_TOKENS}}, **bold**, *italic*, __underline__, > callout, | tables |
  requiresConsent: boolean;
  createdBy: string;
  updatedAt: string;
}

export const LETTER_MERGE_TOKENS: { token: string; label: string; group: string }[] = [
  { token: '{{FULL_NAME}}', label: 'Full Name', group: 'Associate' },
  { token: '{{FIRST_NAME}}', label: 'First Name', group: 'Associate' },
  { token: '{{EMP_CODE}}', label: 'Associate ID', group: 'Associate' },
  { token: '{{APPLICATION_REF}}', label: 'Offer / App Ref', group: 'Associate' },
  { token: '{{ROLE}}', label: 'Designation / Role', group: 'Associate' },
  { token: '{{CATEGORY}}', label: 'Category', group: 'Associate' },
  { token: '{{JOINING_DATE}}', label: 'Date of Joining', group: 'Associate' },
  { token: '{{CONTRACT_END_DATE}}', label: 'Contract End Date', group: 'Associate' },
  { token: '{{RESIDENTIAL_ADDRESS}}', label: 'Address', group: 'Associate' },
  { token: '{{EMAIL}}', label: 'Email', group: 'Associate' },
  { token: '{{MOBILE_NUMBER}}', label: 'Mobile', group: 'Associate' },
  { token: '{{PAN}}', label: 'PAN', group: 'Associate' },
  { token: '{{UAN}}', label: 'UAN', group: 'Associate' },
  { token: '{{CLIENT_NAME}}', label: 'Client Name', group: 'Client' },
  { token: '{{LOCATION}}', label: 'Work Location', group: 'Client' },
  { token: '{{STATE}}', label: 'State', group: 'Client' },
  { token: '{{PO_NUMBER}}', label: 'PO Number', group: 'Client' },
  { token: '{{CLIENT_MANAGER}}', label: 'Reporting Manager', group: 'Client' },
  { token: '{{MONTHLY_GROSS}}', label: 'Monthly Gross', group: 'Compensation' },
  { token: '{{ANNUAL_CTC}}', label: 'Annual CTC', group: 'Compensation' },
  { token: '{{ANNUAL_CTC_WORDS}}', label: 'Annual CTC (Words)', group: 'Compensation' },
  { token: '{{BASIC}}', label: 'Basic Salary', group: 'Compensation' },
  { token: '{{HRA}}', label: 'HRA', group: 'Compensation' },
  { token: '{{SPECIAL_ALLOWANCE}}', label: 'Special Allowance', group: 'Compensation' },
  { token: '{{NET_TAKE_HOME}}', label: 'Est. Net Take-Home', group: 'Compensation' },
  { token: '{{SALARY_TABLE}}', label: 'Full 3-Part Salary Table', group: 'Compensation' },
  { token: '{{EFFECTIVE_DATE}}', label: 'Effective Date', group: 'Custom' },
  { token: '{{PREVIOUS_GROSS}}', label: 'Previous Gross', group: 'Custom' },
  { token: '{{REVISED_GROSS}}', label: 'Revised Gross', group: 'Custom' },
  { token: '{{CUSTOM_REMARK}}', label: 'Remark / Reason', group: 'Custom' },
  { token: '{{TODAY_DATE}}', label: 'Date of Issue', group: 'Dates' },
  { token: '{{OFFER_VALID_UNTIL}}', label: 'Offer Valid Until', group: 'Dates' },
  { token: '{{RESPONSE_DEADLINE}}', label: 'Response Deadline', group: 'Dates' },
  { token: '{{INCIDENT_DATE}}', label: 'Incident / Lapse Date', group: 'Disciplinary' },
  { token: '{{CLAUSE_VIOLATED}}', label: 'Policy / Clause', group: 'Disciplinary' },
  { token: '{{FACTS_SUMMARY}}', label: 'Facts Summary', group: 'Disciplinary' },
  { token: '{{FIRST_SCN_DATE}}', label: '1st SCN Date', group: 'Disciplinary' },
  { token: '{{WARNING_LEVEL}}', label: 'Warning Level', group: 'Disciplinary' },
  { token: '{{REVIEW_DAYS}}', label: 'Review Days (30/60)', group: 'Disciplinary' },
  { token: '{{AGENCY_NAME}}', label: 'Agency Legal Name', group: 'Agency' },
  { token: '{{HR_EMAIL}}', label: 'HR Email', group: 'Agency' },
];

export const loadCustomLetterTemplates = (): CustomLetterTemplate[] => {
  try {
    const raw = storageRepo.getItem(CUSTOM_LETTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomLetterTemplate[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistCustomLetterTemplates = (list: CustomLetterTemplate[]): void => {
  try {
    storageRepo.setItem(CUSTOM_LETTERS_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(CUSTOM_LETTERS_KEY);
  } catch {
    // ignore storage quota
  }
};

export const useCustomLetterTemplates = () => {
  const [templates, setTemplates] = useState<CustomLetterTemplate[]>(loadCustomLetterTemplates);

  useEffect(() => {
    const sync = (): void => setTemplates(loadCustomLetterTemplates());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const upsertTemplate = (tpl: Omit<CustomLetterTemplate, 'id' | 'updatedAt'> & { id?: string }): CustomLetterTemplate => {
    const nowIso = new Date().toISOString().slice(0, 10);
    const cleanId =
      tpl.id?.trim() ||
      `${tpl.title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 28) || 'custom'}_${Date.now()}`;
    const record: CustomLetterTemplate = {
      id: cleanId,
      title: tpl.title.trim(),
      subtitle: tpl.subtitle.trim() || 'Associate Consent & Acknowledgement',
      bodyTemplate: tpl.bodyTemplate,
      requiresConsent: tpl.requiresConsent,
      createdBy: tpl.createdBy,
      updatedAt: nowIso,
    };
    const prev = loadCustomLetterTemplates();
    const exists = prev.some((t) => t.id === cleanId);
    const next = exists ? prev.map((t) => (t.id === cleanId ? record : t)) : [record, ...prev];
    setTemplates(next);
    persistCustomLetterTemplates(next);
    return record;
  };

  const deleteTemplate = (id: string): void => {
    const next = loadCustomLetterTemplates().filter((t) => t.id !== id);
    setTemplates(next);
    persistCustomLetterTemplates(next);
  };

  return { templates, upsertTemplate, deleteTemplate };
};

/** Helper: unzip `word/document.xml` from a `.docx` ArrayBuffer using native DecompressionStream */
const extractDocumentXmlFromDocx = async (buffer: ArrayBuffer): Promise<string> => {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const dec = new TextDecoder('utf-8');
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break; // Local file header signature
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = dec.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;

    if (name === 'word/document.xml') {
      // Handle data descriptor (flag bit 3) where compSize may be 0
      let compData: Uint8Array;
      if (compSize > 0) {
        compData = bytes.subarray(dataStart, dataStart + compSize);
      } else {
        // Scan forward for next ZIP signature
        let end = dataStart;
        while (end + 4 <= bytes.length) {
          const nextSig = view.getUint32(end, true);
          if (nextSig === 0x04034b50 || nextSig === 0x02014b50 || nextSig === 0x08074b50) break;
          end += 1;
        }
        compData = bytes.subarray(dataStart, end);
      }

      if (method === 0) return dec.decode(compData);
      if (method === 8) {
        const DS = (
          window as unknown as {
            DecompressionStream?: new (fmt: string) => TransformStream<Uint8Array, Uint8Array>;
          }
        ).DecompressionStream;
        if (!DS) {
          throw new Error('Browser lacks native DecompressionStream. Please save as .txt or paste formatted text.');
        }
        const stream = new Blob([compData as unknown as BlobPart])
          .stream()
          .pipeThrough(new DS('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
        const text = await new Response(stream).text();
        return text;
      }
      throw new Error(`Unsupported .docx compression method (${method}).`);
    }

    if (compSize === 0) {
      let end = dataStart;
      while (end + 4 <= bytes.length) {
        const nextSig = view.getUint32(end, true);
        if (nextSig === 0x04034b50 || nextSig === 0x02014b50) break;
        end += 1;
      }
      offset = end;
    } else {
      offset = dataStart + compSize;
    }
  }
  throw new Error('Could not locate word/document.xml inside this .docx file.');
};

/** Converts Word XML paragraphs/runs/tables into clean Apxio markdown (`**bold**`, `*italic*`, `__underline__`, `| tables |`) */
const parseWordXmlToFormattedText = (xmlString: string): string => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');
  const body = doc.getElementsByTagNameNS('*', 'body')[0];
  if (!body) return '';

  const readRunText = (r: Element): string => {
    const rPr = r.getElementsByTagNameNS('*', 'rPr')[0];
    const hasTag = (local: string): boolean => {
      if (!rPr) return false;
      const el = rPr.getElementsByTagNameNS('*', local)[0];
      if (!el) return false;
      const val = el.getAttribute('w:val') ?? el.getAttribute('val');
      return val !== '0' && val !== 'false' && val !== 'none';
    };
    let text = '';
    Array.from(r.childNodes).forEach((child) => {
      if (child.nodeType !== 1) return;
      const ln = (child as Element).localName;
      if (ln === 't') text += child.textContent ?? '';
      else if (ln === 'tab') text += '  ';
      else if (ln === 'br') text += '\n';
    });
    if (!text.trim()) return text;
    const isBold = hasTag('b');
    const isItalic = hasTag('i');
    const isUnder = hasTag('u');
    let out = text;
    if (isBold) out = `**${out.trim()}**`;
    if (isItalic) out = `*${out.trim()}*`;
    if (isUnder) out = `__${out.trim()}__`;
    const lead = text.match(/^\s*/)?.[0] ?? '';
    const trail = text.match(/\s*$/)?.[0] ?? '';
    return `${lead}${out}${trail}`;
  };

  const readParagraph = (p: Element): string => {
    const parts: string[] = [];
    Array.from(p.childNodes).forEach((child) => {
      if (child.nodeType !== 1) return;
      const el = child as Element;
      if (el.localName === 'r') parts.push(readRunText(el));
      else if (el.localName === 'hyperlink') {
        Array.from(el.getElementsByTagNameNS('*', 'r')).forEach((r) => parts.push(readRunText(r)));
      }
    });
    return parts.join('').replace(/\*\*\s*\*\*/g, '').replace(/\*\*\*\*/g, '').trim();
  };

  const lines: string[] = [];
  Array.from(body.childNodes).forEach((node) => {
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el.localName === 'p') {
      const txt = readParagraph(el);
      if (txt) lines.push(txt);
    } else if (el.localName === 'tbl') {
      Array.from(el.childNodes).forEach((trNode) => {
        if (trNode.nodeType !== 1 || (trNode as Element).localName !== 'tr') return;
        const cells = Array.from(trNode.childNodes)
          .filter((tc) => tc.nodeType === 1 && (tc as Element).localName === 'tc')
          .map((tc) =>
            Array.from((tc as Element).getElementsByTagNameNS('*', 'p'))
              .map(readParagraph)
              .filter(Boolean)
              .join(' ')
          );
        if (cells.some(Boolean)) lines.push(`| ${cells.join(' | ')} |`);
      });
      lines.push('');
    }
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

export const extractLetterTemplateFromFile = async (file: File): Promise<string> => {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const xml = await extractDocumentXmlFromDocx(buf);
    const parsed = parseWordXmlToFormattedText(xml);
    if (!parsed) throw new Error('No readable text found inside the Word document.');
    return parsed;
  }
  return (await file.text()).replace(/\r\n/g, '\n').trim();
};
