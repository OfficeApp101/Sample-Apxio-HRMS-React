// ============================================================================
// Apxio HRMS — Pure-TypeScript Multi-Sheet Excel (.xlsx) Generator & Parser
// Zero external npm dependencies • Works in Browser & Node/Vitest
// • Sheet 1 (`Import_Data`): Styled headers, 2 pre-filled example rows (or live
//   export rows), frozen top row, and native Excel `<dataValidations>` dropdowns
// • Sheet 2 (`_System_Options`): Exact live system dropdown catalogs
// • Sheet 3 (`Instructions`): Field rules, types, required flags & examples
// ============================================================================

import {
  buildDefaultSampleRows,
  enrichSchemaOptions,
  type BulkFieldDef,
} from './flexibleCsv.engine';
import { buildZipUint8Array } from './zipUtils';

const decodeUtf8 = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b);

// -------------------- OOXML Helpers --------------------

const xmlEscape = (raw: string | number | boolean | undefined | null): string =>
  String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const xmlUnescape = (raw: string): string =>
  raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

export const colIndexToLetter = (idx0: number): string => {
  let n = idx0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

export const colLetterToIndex = (letters: string): number => {
  let acc = 0;
  const clean = letters.toUpperCase();
  for (let i = 0; i < clean.length; i += 1) {
    acc = acc * 26 + (clean.charCodeAt(i) - 64);
  }
  return Math.max(0, acc - 1);
};

const makeCellXml = (
  colIdx0: number,
  rowNum1: number,
  rawVal: string | number | boolean | undefined | null,
  styleIdx = 0,
  forceNumber = false
): string => {
  const ref = `${colIndexToLetter(colIdx0)}${rowNum1}`;
  if (rawVal === undefined || rawVal === null || rawVal === '') {
    return styleIdx > 0 ? `<c r="${ref}" s="${styleIdx}"/>` : '';
  }
  if (forceNumber && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
    return `<c r="${ref}" s="${styleIdx}"><v>${rawVal}</v></c>`;
  }
  const str = String(rawVal);
  if (forceNumber && /^-?\d+(\.\d+)?$/.test(str.trim())) {
    return `<c r="${ref}" s="${styleIdx}"><v>${str.trim()}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${xmlEscape(str)}</t></is></c>`;
};

const buildStylesXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFEF08A"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FF334155"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF312E81"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
  </cellXfs>
</styleSheet>`;

export interface BuildExcelWorkbookParams {
  schema: BulkFieldDef[];
  mode?: 'minimal' | 'full';
  rows?: Array<Record<string, string | number | boolean | undefined>>;
  dynamicOptions?: Record<string, readonly string[]>;
  isTemplate?: boolean;
  validationRowLimit?: number;
}

/**
 * Generates a real 3-sheet `.xlsx` workbook as `Uint8Array`:
 * - Sheet 1: `Import_Data` (Header + 2 Example Rows or Live Data + Excel Dropdowns)
 * - Sheet 2: `_System_Options` (Live dropdown lists bound via Data Validation formulas)
 * - Sheet 3: `Instructions` (Column documentation, types, hints & examples)
 */
export const buildExcelWorkbookBytes = (params: BuildExcelWorkbookParams): Uint8Array => {
  const {
    schema,
    mode = 'full',
    rows,
    dynamicOptions,
    isTemplate = true,
    validationRowLimit = 500,
  } = params;

  const enriched = enrichSchemaOptions(schema, dynamicOptions);
  const cols = mode === 'minimal' ? enriched.filter((f) => f.required) : enriched;
  const effectiveRows =
    rows && rows.length > 0 ? rows : buildDefaultSampleRows(cols);

  // ---- Build Sheet 2: _System_Options (one column per field that has dropdown options) ----
  const optionColumns: Array<{ fieldKey: string; colLetter: string; count: number; options: readonly string[] }> = [];
  cols.forEach((f) => {
    const opts =
      f.options && f.options.length > 0
        ? f.options
        : f.type === 'boolean'
        ? (['true', 'false'] as const)
        : undefined;
    if (opts && opts.length > 0) {
      optionColumns.push({
        fieldKey: f.key,
        colLetter: colIndexToLetter(optionColumns.length),
        count: opts.length,
        options: opts,
      });
    }
  });

  const optColByKey = new Map(optionColumns.map((o) => [o.fieldKey, o]));
  const maxOptRows = optionColumns.reduce((mx, o) => Math.max(mx, o.count), 0);

  const sheet2RowsXml: string[] = [];
  if (optionColumns.length > 0) {
    const hdrCells = optionColumns
      .map((o, idx) => makeCellXml(idx, 1, o.fieldKey, 2))
      .join('');
    sheet2RowsXml.push(`<row r="1">${hdrCells}</row>`);
    for (let r = 0; r < maxOptRows; r += 1) {
      const cells = optionColumns
        .map((o, idx) => (r < o.options.length ? makeCellXml(idx, r + 2, o.options[r], 0) : ''))
        .filter(Boolean)
        .join('');
      if (cells) sheet2RowsXml.push(`<row r="${r + 2}">${cells}</row>`);
    }
  } else {
    sheet2RowsXml.push(`<row r="1">${makeCellXml(0, 1, 'No Dropdown Options', 2)}</row>`);
  }

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetData>${sheet2RowsXml.join('')}</sheetData>
</worksheet>`;

  // ---- Build Sheet 1: Import_Data (with real Excel Data Validations) ----
  const colWidthsXml = cols
    .map((f, idx) => {
      const w = Math.min(38, Math.max(14, f.key.length + 5, (f.sample?.length ?? 10) + 4));
      return `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`;
    })
    .join('');

  const sheet1RowsXml: string[] = [];
  const headerCellsXml = cols
    .map((f, idx) => makeCellXml(idx, 1, f.key, f.required ? 1 : 2))
    .join('');
  sheet1RowsXml.push(`<row r="1" ht="22" customHeight="1">${headerCellsXml}</row>`);

  effectiveRows.forEach((row, rIdx) => {
    const excelRow = rIdx + 2;
    const styleIdx = isTemplate && (!rows || rows.length === 0) ? 3 : 0;
    const cellsXml = cols
      .map((f, cIdx) => {
        const val = row[f.key];
        const isNum = f.type === 'number';
        return makeCellXml(cIdx, excelRow, val, styleIdx, isNum);
      })
      .filter(Boolean)
      .join('');
    sheet1RowsXml.push(`<row r="${excelRow}">${cellsXml}</row>`);
  });

  const maxDvRow = Math.max(validationRowLimit, effectiveRows.length + 200);
  const dvItemsXml: string[] = [];
  cols.forEach((f, idx) => {
    const optMeta = optColByKey.get(f.key);
    if (!optMeta) return;
    const targetCol = colIndexToLetter(idx);
    const sqref = `${targetCol}2:${targetCol}${maxDvRow}`;
    const formula = `'_System_Options'!$${optMeta.colLetter}$2:$${optMeta.colLetter}$${optMeta.count + 1}`;
    dvItemsXml.push(
      `<dataValidation type="list" allowBlank="${f.required ? '0' : '1'}" showInputMessage="1" showErrorMessage="1" promptTitle="${xmlEscape(f.label)}" prompt="${xmlEscape('Select a valid system value from the dropdown')}" sqref="${sqref}"><formula1>${formula.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</formula1></dataValidation>`
    );
  });

  const dataValidationsXml =
    dvItemsXml.length > 0
      ? `<dataValidations count="${dvItemsXml.length}">${dvItemsXml.join('')}</dataValidations>`
      : '';

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${colWidthsXml}</cols>
  <sheetData>${sheet1RowsXml.join('')}</sheetData>
  ${dataValidationsXml}
</worksheet>`;

  // ---- Build Sheet 3: Instructions ----
  const instrHeaders = [
    'Column Header (Exact Key)',
    'Field Label',
    'Required?',
    'Data Type',
    'Allowed Dropdown Options',
    'Format / Notes',
    'Example 1',
    'Example 2',
  ];
  const instrRowsXml: string[] = [
    `<row r="1">${instrHeaders.map((h, idx) => makeCellXml(idx, 1, h, 2)).join('')}</row>`,
  ];
  cols.forEach((f, idx) => {
    const rNum = idx + 2;
    const optStr =
      f.options && f.options.length > 0
        ? f.options.length > 10
          ? `${f.options.slice(0, 8).join(', ')} ... (${f.options.length} total — see _System_Options)`
          : f.options.join(' | ')
        : f.type === 'boolean'
        ? 'true | false'
        : 'Free Text / Formatted Value';
    const cells = [
      makeCellXml(0, rNum, f.key, 0),
      makeCellXml(1, rNum, f.label, 0),
      makeCellXml(2, rNum, f.required ? 'REQUIRED' : 'Optional', 0),
      makeCellXml(3, rNum, f.type, 0),
      makeCellXml(4, rNum, optStr, 0),
      makeCellXml(5, rNum, f.hint || '', 0),
      makeCellXml(6, rNum, f.sample || '', 0),
      makeCellXml(7, rNum, f.sample2 || f.sample || '', 0),
    ]
      .filter(Boolean)
      .join('');
    instrRowsXml.push(`<row r="${rNum}">${cells}</row>`);
  });

  const sheet3Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <cols>
    <col min="1" max="1" width="24" customWidth="1"/>
    <col min="2" max="2" width="26" customWidth="1"/>
    <col min="3" max="3" width="12" customWidth="1"/>
    <col min="4" max="4" width="12" customWidth="1"/>
    <col min="5" max="5" width="44" customWidth="1"/>
    <col min="6" max="6" width="28" customWidth="1"/>
    <col min="7" max="7" width="22" customWidth="1"/>
    <col min="8" max="8" width="22" customWidth="1"/>
  </cols>
  <sheetData>${instrRowsXml.join('')}</sheetData>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Import_Data" sheetId="1" r:id="rId1"/>
    <sheet name="_System_Options" sheetId="2" r:id="rId2"/>
    <sheet name="Instructions" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZipUint8Array([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: buildStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
    { name: 'xl/worksheets/sheet3.xml', content: sheet3Xml },
  ]);
};

export const downloadExcelWorkbook = (
  filename: string,
  params: BuildExcelWorkbookParams
): void => {
  const bytes = buildExcelWorkbookBytes(params);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

// -------------------- Pure-TS `.xlsx` Reader (STORE + DEFLATE) --------------------

const inflateRawBytes = async (comp: Uint8Array): Promise<Uint8Array> => {
  const DS = (
    globalThis as unknown as {
      DecompressionStream?: new (fmt: string) => TransformStream<Uint8Array, Uint8Array>;
    }
  ).DecompressionStream;
  if (!DS) {
    throw new Error('This browser does not support native DecompressionStream for compressed .xlsx files. Save as .csv and upload.');
  }
  const stream = new Blob([comp as unknown as BlobPart])
    .stream()
    .pipeThrough(new DS('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
};

export const unzipEntriesFromBytes = async (
  bytes: Uint8Array
): Promise<Map<string, string>> => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = decodeUtf8(bytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;

    let compData: Uint8Array;
    let nextOffset: number;
    if (compSize > 0) {
      compData = bytes.subarray(dataStart, dataStart + compSize);
      nextOffset = dataStart + compSize;
    } else {
      let end = dataStart;
      while (end + 4 <= bytes.length) {
        const nextSig = view.getUint32(end, true);
        if (nextSig === 0x04034b50 || nextSig === 0x02014b50 || nextSig === 0x08074b50) break;
        end += 1;
      }
      compData = bytes.subarray(dataStart, end);
      nextOffset = view.getUint32(end, true) === 0x08074b50 ? end + 16 : end;
    }

    if (
      name.endsWith('.xml') ||
      name.endsWith('.rels')
    ) {
      if (method === 0) {
        out.set(name, decodeUtf8(compData));
      } else if (method === 8) {
        const inflated = await inflateRawBytes(compData);
        out.set(name, decodeUtf8(inflated));
      }
    }

    offset = nextOffset;
  }

  return out;
};

const parseSharedStringsXml = (xml: string): string[] => {
  const strings: string[] = [];
  const siMatches = xml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
  for (const si of siMatches) {
    const tParts = Array.from(si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)).map((m) =>
      xmlUnescape(m[1])
    );
    strings.push(tParts.join(''));
  }
  return strings;
};

const csvEscape = (val: string): string => {
  if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
};

/**
 * Parses Sheet 1 of any uploaded `.xlsx` file (Excel, Google Sheets, LibreOffice, or Apxio template)
 * into clean RFC-4180 CSV text for unified validation & preview in `SmartBulkUploadModal`.
 */
export const parseExcelWorkbookToCsv = async (bytes: Uint8Array): Promise<string> => {
  const entries = await unzipEntriesFromBytes(bytes);
  const sheetXml =
    entries.get('xl/worksheets/sheet1.xml') ??
    Array.from(entries.entries()).find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1];

  if (!sheetXml) {
    throw new Error('No worksheet found inside this .xlsx file.');
  }

  const sharedStringsXml = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsXml ? parseSharedStringsXml(sharedStringsXml) : [];

  const rows: string[][] = [];
  let maxCols = 0;

  const rowBlocks = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];
  for (const rowXml of rowBlocks) {
    const rowCells: string[] = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    let sequentialCol = 0;

    while ((cellMatch = cellRegex.exec(rowXml)) !== null) {
      const attrs = cellMatch[1] ?? '';
      const inner = cellMatch[2] ?? '';
      const refMatch = /\br="([A-Za-z]+)\d+"/.exec(attrs);
      const colIdx = refMatch ? colLetterToIndex(refMatch[1]) : sequentialCol;
      sequentialCol = colIdx + 1;

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        value = Array.from(inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g))
          .map((m) => xmlUnescape(m[1]))
          .join('');
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const rawV = vMatch ? xmlUnescape(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number.parseInt(rawV, 10);
          value = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else if (cellType === 'b') {
          value = rawV === '1' ? 'true' : 'false';
        } else {
          value = rawV;
        }
      }

      while (rowCells.length <= colIdx) rowCells.push('');
      rowCells[colIdx] = value;
      if (rowCells.length > maxCols) maxCols = rowCells.length;
    }

    if (rowCells.some((c) => c.trim().length > 0)) {
      rows.push(rowCells);
    }
  }

  return rows
    .map((r) => {
      const padded = [...r];
      while (padded.length < maxCols) padded.push('');
      return padded.map((c) => csvEscape(c)).join(',');
    })
    .join('\n');
};
