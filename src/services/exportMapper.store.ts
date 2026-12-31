// ============================================================================
// Apxio HRMS — Configurable Export Template & Column Mapper (Step 4)
// Lets Finance configure Bank NEFT (HDFC/ICICI/Axis/SBI), Accounting JV
// (Tally/Zoho/SAP), and Custom MIS CSV column mappings without code changes.
// Persisted via `storageRepo` under `apxio_export_templates_v1`.
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const EXPORT_TEMPLATES_STORAGE_KEY = 'apxio_export_templates_v1';

export type ExportTemplateKind = 'BANK_NEFT' | 'ACCOUNTING_JV' | 'CUSTOM_MIS';

export interface ExportColumnMapping {
  header: string;
  sourceField: string; // dot-path or flat key e.g. 'empCode', 'netTakeHome', 'bankAccountNumber'
  staticValue?: string;
  format?: 'raw' | 'uppercase' | 'inr_rounded';
}

export interface ExportTemplateDef {
  id: string;
  name: string;
  kind: ExportTemplateKind;
  delimiter: ',' | '\t' | '|';
  includeHeader: boolean;
  columns: ExportColumnMapping[];
}

export const DEFAULT_EXPORT_TEMPLATES: ExportTemplateDef[] = [
  {
    id: 'exp-neft-standard',
    name: 'Standard Pan-India Bank NEFT',
    kind: 'BANK_NEFT',
    delimiter: ',',
    includeHeader: true,
    columns: [
      { header: 'EmpCode', sourceField: 'empCode' },
      { header: 'BeneficiaryName', sourceField: 'fullName', format: 'uppercase' },
      { header: 'AccountNumber', sourceField: 'bankAccountNumber' },
      { header: 'IFSC', sourceField: 'ifscCode', format: 'uppercase' },
      { header: 'NetAmountINR', sourceField: 'netTakeHome', format: 'inr_rounded' },
      { header: 'PaymentMode', sourceField: '', staticValue: 'NEFT' },
    ],
  },
  {
    id: 'exp-jv-tally',
    name: 'Tally / Zoho Payroll JV Summary',
    kind: 'ACCOUNTING_JV',
    delimiter: ',',
    includeHeader: true,
    columns: [
      { header: 'CostCenter', sourceField: 'clientName' },
      { header: 'EmpCode', sourceField: 'empCode' },
      { header: 'EarnedGross', sourceField: 'earnedGross', format: 'inr_rounded' },
      { header: 'EmployerCTC', sourceField: 'totalEmployerCTC', format: 'inr_rounded' },
      { header: 'NetPayable', sourceField: 'netTakeHome', format: 'inr_rounded' },
    ],
  },
];

export const readExportTemplates = (): ExportTemplateDef[] => {
  const saved = storageRepo.getJson<ExportTemplateDef[] | null>(
    EXPORT_TEMPLATES_STORAGE_KEY,
    null
  );
  return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_EXPORT_TEMPLATES;
};

export const writeExportTemplates = (list: ExportTemplateDef[]): void => {
  storageRepo.setJson(EXPORT_TEMPLATES_STORAGE_KEY, list);
  notifyAuxStoreChanged(EXPORT_TEMPLATES_STORAGE_KEY);
};

const readPath = (obj: Record<string, unknown>, path: string): unknown => {
  if (!path) return '';
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return '';
  }, obj);
};

const escapeCell = (val: string, delim: string): string => {
  if (val.includes(delim) || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
};

/** Renders any array of domain rows into CSV/TSV/Pipe output using a saved ExportTemplateDef */
export const renderMappedExport = (
  template: ExportTemplateDef,
  rows: Record<string, unknown>[]
): string => {
  const lines: string[] = [];
  if (template.includeHeader) {
    lines.push(
      template.columns.map((c) => escapeCell(c.header, template.delimiter)).join(template.delimiter)
    );
  }
  rows.forEach((row) => {
    const cells = template.columns.map((col) => {
      const raw = col.staticValue !== undefined ? col.staticValue : readPath(row, col.sourceField);
      let str = raw === null || raw === undefined ? '' : String(raw);
      if (col.format === 'uppercase') str = str.toUpperCase();
      else if (col.format === 'inr_rounded') {
        const num = Number(raw);
        str = Number.isFinite(num) ? String(Math.round(num)) : '0';
      }
      return escapeCell(str, template.delimiter);
    });
    lines.push(cells.join(template.delimiter));
  });
  return lines.join('\r\n');
};

export const useExportTemplates = () => {
  const [templates, setTemplates] = useState<ExportTemplateDef[]>(readExportTemplates);

  useEffect(() => {
    const sync = (): void => setTemplates(readExportTemplates());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const upsertTemplate = (tpl: ExportTemplateDef): void => {
    const prev = readExportTemplates();
    const exists = prev.some((t) => t.id === tpl.id);
    const next = exists ? prev.map((t) => (t.id === tpl.id ? tpl : t)) : [...prev, tpl];
    setTemplates(next);
    writeExportTemplates(next);
  };

  const deleteTemplate = (id: string): void => {
    const next = readExportTemplates().filter((t) => t.id !== id);
    setTemplates(next);
    writeExportTemplates(next);
  };

  return { templates, upsertTemplate, deleteTemplate };
};
