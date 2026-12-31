import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import {
  buildCsvTemplate,
  enrichSchemaOptions,
  parseFlexibleCsv,
  type BulkFieldDef,
  type ParsedBulkRow,
} from '../../engine/flexibleCsv.engine';
import {
  downloadExcelWorkbook,
  parseExcelWorkbookToCsv,
} from '../../engine/excelWorkbook.engine';
import { downloadFile } from '../../engine/formatters';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from './Modal';

export type BulkImportMode = 'upsert' | 'create' | 'update';

export interface SmartBulkPreviewRow {
  rowNumber: number;
  action: 'create' | 'update' | 'skip';
  status: 'valid' | 'warning' | 'blocked';
  primaryLabel: string;
  secondaryLabel: string;
  changedFields: string[];
  notes: string[];
}

export interface SmartBulkUploadModalProps {
  dark: boolean;
  title: string;
  subtitle: string;
  filePrefix: string;
  schema: BulkFieldDef[];
  initialCsv?: string;
  allowUpsertModes?: boolean;
  /** Optional sample rows for Minimal/Full template downloads */
  sampleRows?: Array<Record<string, string | number | boolean | undefined>>;
  /** Optional current data rows to export for Excel bulk-edit & re-upload */
  exportCurrentRows?: Array<Record<string, string | number | boolean | undefined>>;
  /** Live system dropdown options keyed by schema field key (e.g. ClientId, PONumber, RecruiterName) */
  dynamicOptions?: Record<string, readonly string[]>;
  /** Custom slot above textarea (e.g., Default Client dropdown, Client ID chips) */
  headerSlot?: React.ReactNode;
  onEvaluateRow: (
    row: ParsedBulkRow,
    mode: BulkImportMode
  ) => SmartBulkPreviewRow;
  onCommit: (rows: ParsedBulkRow[], mode: BulkImportMode) => void;
  onClose: () => void;
}

export const SmartBulkUploadModal: React.FC<SmartBulkUploadModalProps> = ({
  dark,
  title,
  subtitle,
  filePrefix,
  schema,
  initialCsv = '',
  allowUpsertModes = true,
  sampleRows,
  exportCurrentRows,
  dynamicOptions,
  headerSlot,
  onEvaluateRow,
  onCommit,
  onClose,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [csvText, setCsvText] = useState<string>(initialCsv);
  const [mode, setMode] = useState<BulkImportMode>('upsert');
  const [previewed, setPreviewed] = useState<boolean>(false);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const PAGE_SIZE = 50;

  const [uploadError, setUploadError] = useState<string>('');
  const effectiveSchema = useMemo(
    () => enrichSchemaOptions(schema, dynamicOptions),
    [schema, dynamicOptions]
  );
  const parsed = useMemo(
    () => parseFlexibleCsv(csvText, effectiveSchema),
    [csvText, effectiveSchema]
  );

  const evaluated = useMemo(
    () => parsed.rows.map((r) => ({ raw: r, eval: onEvaluateRow(r, mode) })),
    [parsed.rows, mode, onEvaluateRow]
  );

  const counts = useMemo(() => {
    let valid = 0;
    let warnings = 0;
    let blocked = 0;
    let creates = 0;
    let updates = 0;
    evaluated.forEach(({ eval: ev }) => {
      if (ev.status === 'blocked') blocked += 1;
      else if (ev.status === 'warning') warnings += 1;
      else valid += 1;
      if (ev.status !== 'blocked') {
        if (ev.action === 'create') creates += 1;
        else if (ev.action === 'update') updates += 1;
      }
    });
    return { valid, warnings, blocked, creates, updates, importable: creates + updates };
  }, [evaluated]);

  const requiredCols = useMemo(() => effectiveSchema.filter((f) => f.required), [effectiveSchema]);
  const optionalCols = useMemo(() => effectiveSchema.filter((f) => !f.required), [effectiveSchema]);

  const totalPreviewPages = Math.max(1, Math.ceil(evaluated.length / PAGE_SIZE));
  const safePage = Math.min(previewPage, totalPreviewPages);
  const pagedEvaluated = evaluated.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleFileLoad = (file?: File): void => {
    if (!file) return;
    setUploadError('');
    const isExcel =
      file.name.toLowerCase().endsWith('.xlsx') ||
      file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (isExcel) {
      void file
        .arrayBuffer()
        .then((buf) => parseExcelWorkbookToCsv(new Uint8Array(buf)))
        .then((csv) => {
          setCsvText(csv);
          setPreviewed(true);
          setPreviewPage(1);
        })
        .catch((err) => {
          setUploadError(
            err instanceof Error ? err.message : 'Could not read .xlsx workbook. Try saving as .csv.'
          );
        });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ''));
      setPreviewed(true);
      setPreviewPage(1);
    };
    reader.readAsText(file);
  };

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      <div className="space-y-3 text-xs">
        {/* Templates, File Upload & Upsert Mode Toolbar */}
        <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                downloadExcelWorkbook(`${filePrefix}_Template_Dropdowns.xlsx`, {
                  schema: effectiveSchema,
                  mode: 'full',
                  rows: sampleRows,
                  dynamicOptions,
                  isTemplate: true,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
              title="Multi-sheet Excel (.xlsx) with live system dropdowns & 2 pre-filled example rows"
            >
              <FileSpreadsheet className="w-3 h-3" /> Excel Template (.xlsx • Dropdowns + 2 Examples)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadExcelWorkbook(`${filePrefix}_Minimal_Template.xlsx`, {
                  schema: effectiveSchema,
                  mode: 'minimal',
                  rows: sampleRows,
                  dynamicOptions,
                  isTemplate: true,
                })
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-emerald-500 text-emerald-400`}
            >
              <Download className="w-3 h-3" /> Minimal .XLSX ({requiredCols.length} cols)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  `${filePrefix}_Full_Template.csv`,
                  buildCsvTemplate(effectiveSchema, 'full', sampleRows),
                  'text/csv'
                )
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-indigo-500 text-indigo-300`}
            >
              <Download className="w-3 h-3" /> CSV Template ({effectiveSchema.length} cols)
            </button>
            {exportCurrentRows && exportCurrentRows.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    downloadExcelWorkbook(`${filePrefix}_Current_Export.xlsx`, {
                      schema: effectiveSchema,
                      mode: 'full',
                      rows: exportCurrentRows,
                      dynamicOptions,
                      isTemplate: false,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
                >
                  <FileSpreadsheet className="w-3 h-3" /> Export .XLSX ({exportCurrentRows.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `${filePrefix}_Current_Export.csv`,
                      buildCsvTemplate(effectiveSchema, 'full', exportCurrentRows),
                      'text/csv'
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
                >
                  <Download className="w-3 h-3" /> Export .CSV
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
            >
              <Upload className="w-3 h-3" /> Upload .XLSX / .CSV
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values"
              className="hidden"
              onChange={(e) => {
                handleFileLoad(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          {allowUpsertModes && (
            <select
              aria-label="Bulk import mode"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as BulkImportMode);
                setPreviewed(true);
              }}
              className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold ${inp}`}
            >
              <option value="upsert">Mode: Create + Update (Upsert)</option>
              <option value="create">Mode: Create New Only</option>
              <option value="update">Mode: Update Existing Only</option>
            </select>
          )}
        </div>

        {uploadError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] font-semibold text-rose-300">
            {uploadError}
          </div>
        )}
        {headerSlot}

        {/* Schema Chips (Required vs Optional) */}
        <div className={`rounded-xl border p-2.5 space-y-1.5 text-[10px] ${bdr}`}>
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-extrabold text-emerald-400 mr-1">Required:</span>
            {requiredCols.map((f) => (
              <span
                key={f.key}
                className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono font-bold text-emerald-300"
                title={f.hint || f.label}
              >
                {f.key}*
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className={`font-bold mr-1 ${muted}`}>Optional (include any subset in any order):</span>
            {optionalCols.map((f) => (
              <span
                key={f.key}
                className={`rounded border px-1.5 py-0.5 font-mono ${bdr} ${muted}`}
                title={f.hint || f.label}
              >
                {f.key}
              </span>
            ))}
            <span className={`ml-1 ${muted}`}>• Tip: type <strong className="font-mono text-amber-300">CLEAR</strong> to wipe an existing field</span>
          </div>
        </div>

        {/* Paste Area */}
        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            setPreviewed(false);
            setPreviewPage(1);
          }}
          placeholder="Paste CSV or Excel tab-separated rows with a header line (e.g. FullName,Mobile,ClientId,PAN,UAN,BankAccountNumber,IFSC)..."
          className={`w-full rounded-xl border p-3 font-mono text-[11px] outline-none ${inp}`}
        />

        {/* Detected Columns Strip */}
        {csvText.trim() && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className={`font-bold ${muted}`}>
              {parsed.hasHeader ? 'Header Mode' : 'Positional Mode'} — Mapped {parsed.presentKeys.length} col(s):
            </span>
            {parsed.presentKeys.slice(0, 14).map((k) => (
              <span key={k} className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-indigo-300">
                {k}
              </span>
            ))}
            {parsed.presentKeys.length > 14 && (
              <span className={muted}>+{parsed.presentKeys.length - 14} more</span>
            )}
            {parsed.unknownHeaders.length > 0 && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-amber-300">
                Ignored: {parsed.unknownHeaders.join(', ')}
              </span>
            )}
          </div>
        )}

        {/* Dry-Run Preview Table */}
        {previewed && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-emerald-400">
                  ✓ {counts.valid} Valid
                </span>
                <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-amber-300">
                  ⚠ {counts.warnings} Warnings
                </span>
                <span className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-rose-300">
                  ✕ {counts.blocked} Blocked
                </span>
                <span className="rounded-lg bg-indigo-500/15 px-2.5 py-1 text-indigo-300">
                  {counts.creates} New • {counts.updates} Update
                </span>
              </div>
              {totalPreviewPages > 1 && (
                <span className={`font-mono text-[10px] ${muted}`}>
                  Page {safePage}/{totalPreviewPages} ({evaluated.length} rows)
                </span>
              )}
            </div>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="max-h-60 overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className={`sticky top-0 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                    <tr>
                      <th className="px-3 py-1.5">#</th>
                      <th className="px-2 py-1.5">Action</th>
                      <th className="px-2 py-1.5">Record</th>
                      <th className="px-2 py-1.5">Fields to Apply</th>
                      <th className="px-3 py-1.5">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {pagedEvaluated.length === 0 ? (
                      <tr>
                        <td colSpan={5} className={`px-4 py-6 text-center ${muted}`}>
                          No data rows detected. Add at least one row below the header.
                        </td>
                      </tr>
                    ) : (
                      pagedEvaluated.map(({ eval: ev }) => (
                        <tr
                          key={ev.rowNumber}
                          className={
                            ev.status === 'blocked'
                              ? 'bg-rose-500/10'
                              : ev.status === 'warning'
                              ? 'bg-amber-500/5'
                              : ''
                          }
                        >
                          <td className="px-3 py-1.5 font-mono text-[10px]">{ev.rowNumber}</td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                ev.action === 'update'
                                  ? 'bg-cyan-500/20 text-cyan-300'
                                  : ev.action === 'create'
                                  ? 'bg-indigo-500/20 text-indigo-300'
                                  : 'bg-slate-500/20 text-slate-400'
                              }`}
                            >
                              {ev.action}
                            </span>
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="font-bold">{ev.primaryLabel}</div>
                            <div className={`font-mono text-[10px] ${muted}`}>{ev.secondaryLabel}</div>
                          </td>
                          <td className={`px-2 py-1.5 font-mono text-[10px] ${muted}`}>
                            {ev.changedFields.length > 0 ? ev.changedFields.slice(0, 8).join(', ') : '—'}
                            {ev.changedFields.length > 8 ? ` +${ev.changedFields.length - 8}` : ''}
                          </td>
                          <td className="px-3 py-1.5">
                            {ev.notes.length === 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                                <CheckCircle2 className="w-3 h-3" /> Ready
                              </span>
                            ) : (
                              <span className={ev.status === 'blocked' ? 'text-rose-300 font-bold' : 'text-amber-300'}>
                                {ev.notes.join(' • ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Footer Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setPreviewed(true);
              setPreviewPage(1);
            }}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr} hover:border-indigo-500`}
          >
            Dry-Run Preview ({parsed.rows.length})
          </button>
          <button
            type="button"
            disabled={counts.importable === 0}
            onClick={() => {
              const validRows = evaluated
                .filter(({ eval: ev }) => ev.status !== 'blocked' && ev.action !== 'skip')
                .map(({ raw }) => raw);
              onCommit(validRows, mode);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 disabled:opacity-45 px-5 py-2 font-bold text-white shadow cursor-pointer"
          >
            Apply {counts.importable} Row(s)
            {counts.updates > 0 && counts.creates > 0
              ? ` (${counts.creates} New / ${counts.updates} Update)`
              : ''}
          </button>
        </div>
      </div>
    </Modal>
  );
};
