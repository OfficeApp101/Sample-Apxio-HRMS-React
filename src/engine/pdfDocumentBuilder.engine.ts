// ============================================================================
// Apxio HRMS — Branded A4 PDF Generator (`pdf-lib`) — 1-to-1 Letterhead Parity
// Embeds high-DPI rasterized `/brand/apxio-logo-primary.svg` and
// `/brand/apxio-hr-signature-seal.svg`, draws real bordered tables, inline
// **bold** runs, callout boxes, checklists, signatory/seal & acceptance blocks.
// ============================================================================

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type { AgencyProfile } from '../types/hrms.types';
import type { ClickwrapSignatureRecord } from '../services/clickwrap.store';

export const toWinAnsiSafe = (raw: string): string =>
  String(raw ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[•●▪]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/✓|✔/g, '[OK]')
    .replace(/✕|✖/g, '[X]')
    .replace(/×/g, 'x')
    .replace(/−/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\r\n\t]/g, '');

export const htmlToCleanPlainText = (html: string): string => {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const src = bodyMatch ? bodyMatch[1] : html;
  return src
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<div class="(?:print-bar|no-print-bar|toolbar)"[\s\S]*?<\/div>/gi, '')
    .replace(/<tr[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '  |  ')
    .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const pngAssetCache = new Map<string, { bytes: Uint8Array; width: number; height: number } | null>();

const rasterizeSvgToPng = async (
  relativePath: string,
  targetWidthPx: number
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> => {
  const cacheKey = `${relativePath}::${targetWidthPx}`;
  if (pngAssetCache.has(cacheKey)) {
    return pngAssetCache.get(cacheKey) ?? null;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    pngAssetCache.set(cacheKey, null);
    return null;
  }
  try {
    const url = `${window.location.origin}${relativePath.startsWith('/') ? relativePath : `/${relativePath}`}`;
    const res = await fetch(url);
    if (!res.ok) {
      pngAssetCache.set(cacheKey, null);
      return null;
    }
    const svgText = await res.text();
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('SVG image load failed'));
        el.src = objUrl;
      });
      const natW = img.naturalWidth || 320;
      const natH = img.naturalHeight || 96;
      const scale = targetWidthPx / natW;
      const outW = Math.max(1, Math.round(natW * scale));
      const outH = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(img, 0, 0, outW, outH);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!pngBlob) return null;
      const bytes = new Uint8Array(await pngBlob.arrayBuffer());
      const result = { bytes, width: outW, height: outH };
      pngAssetCache.set(cacheKey, result);
      return result;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    pngAssetCache.set(cacheKey, null);
    return null;
  }
};

interface InlineSegment {
  text: string;
  bold: boolean;
}

const parseInlineBold = (raw: string): InlineSegment[] => {
  const clean = toWinAnsiSafe(raw);
  const parts = clean.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map((p) =>
    p.startsWith('**') && p.endsWith('**') && p.length > 4
      ? { text: p.slice(2, -2), bold: true }
      : { text: p.replace(/\*\*/g, ''), bold: false }
  );
};

interface WrappedRichLine {
  tokens: Array<{ text: string; bold: boolean }>;
}

const wrapRichText = (
  raw: string,
  fontRegular: PDFFont,
  fontBold: PDFFont,
  fontSize: number,
  maxWidth: number
): WrappedRichLine[] => {
  const segs = parseInlineBold(raw);
  const wordTokens: Array<{ text: string; bold: boolean }> = [];
  segs.forEach((s) => {
    const words = s.text.split(/(\s+)/).filter((w) => w.length > 0);
    words.forEach((w) => wordTokens.push({ text: w, bold: s.bold }));
  });

  const lines: WrappedRichLine[] = [];
  let curTokens: Array<{ text: string; bold: boolean }> = [];
  let curWidth = 0;

  const measure = (t: string, bold: boolean): number =>
    (bold ? fontBold : fontRegular).widthOfTextAtSize(t, fontSize);

  for (const tok of wordTokens) {
    if (curTokens.length === 0 && /^\s+$/.test(tok.text)) continue;
    const w = measure(tok.text, tok.bold);
    if (curWidth + w <= maxWidth || curTokens.length === 0) {
      curTokens.push(tok);
      curWidth += w;
    } else {
      while (curTokens.length > 0 && /^\s+$/.test(curTokens[curTokens.length - 1].text)) {
        curTokens.pop();
      }
      lines.push({ tokens: curTokens });
      if (/^\s+$/.test(tok.text)) {
        curTokens = [];
        curWidth = 0;
      } else {
        curTokens = [tok];
        curWidth = w;
      }
    }
  }
  if (curTokens.length > 0) {
    while (curTokens.length > 0 && /^\s+$/.test(curTokens[curTokens.length - 1].text)) {
      curTokens.pop();
    }
    if (curTokens.length > 0) lines.push({ tokens: curTokens });
  }
  return lines.length > 0 ? lines : [{ tokens: [] }];
};

const drawRichLine = (
  page: PDFPage,
  line: WrappedRichLine,
  x: number,
  y: number,
  fontRegular: PDFFont,
  fontBold: PDFFont,
  fontSize: number,
  color: ReturnType<typeof rgb>
): void => {
  let cursorX = x;
  for (const tok of line.tokens) {
    const f = tok.bold ? fontBold : fontRegular;
    page.drawText(tok.text, { x: cursorX, y, size: fontSize, font: f, color });
    cursorX += f.widthOfTextAtSize(tok.text, fontSize);
  }
};

export interface BrandedPdfParams {
  title: string;
  subtitle?: string;
  deptLabel?: string;
  metaGrid?: Array<{ label: string; value: string; mono?: boolean }>;
  metaRows?: Array<[string, string]>;
  bodyText: string;
  agency: AgencyProfile;
  footerRef?: string;
  includeSignatoryBlock?: boolean;
  clickwrap?: ClickwrapSignatureRecord;
  acceptanceBox?: {
    heading: string;
    declaration: string;
    signatureLabel: string;
    idLabel: string;
    idValue: string;
    state: string;
  };
}

/** Builds a true Branded A4 PDF binary (`Uint8Array`) with 1-to-1 letterhead parity */
export const buildBrandedPdfBytes = async (params: BrandedPdfParams): Promise<Uint8Array> => {
  const {
    title,
    subtitle,
    deptLabel = 'HUMAN RESOURCES & PEOPLE OPERATIONS',
    metaGrid,
    metaRows = [],
    bodyText,
    agency,
    footerRef,
    includeSignatoryBlock = true,
    clickwrap,
    acceptanceBox,
  } = params;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(title));
  pdfDoc.setAuthor(toWinAnsiSafe(agency.legalName || 'Apxio HRMS'));
  pdfDoc.setCreator('Apxio HRMS Branded PDF Engine');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const [logoPng, sealPng] = await Promise.all([
    rasterizeSvgToPng('/brand/apxio-logo-primary.svg', 420),
    includeSignatoryBlock ? rasterizeSvgToPng('/brand/apxio-hr-signature-seal.svg', 480) : Promise.resolve(null),
  ]);

  let logoImg: PDFImage | null = null;
  let sealImg: PDFImage | null = null;
  try {
    if (logoPng) logoImg = await pdfDoc.embedPng(logoPng.bytes);
  } catch {
    logoImg = null;
  }
  try {
    if (sealPng) sealImg = await pdfDoc.embedPng(sealPng.bytes);
  } catch {
    sealImg = null;
  }

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 40;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const FOOTER_Y = 26;
  const MIN_Y = 64;

  const INDIGO = rgb(0.31, 0.275, 0.898);
  const EMERALD = rgb(0.063, 0.725, 0.506);
  const SLATE_900 = rgb(0.059, 0.09, 0.165);
  const SLATE_800 = rgb(0.118, 0.161, 0.231);
  const SLATE_500 = rgb(0.392, 0.455, 0.545);
  const BORDER = rgb(0.84, 0.88, 0.92);
  const BG_SOFT = rgb(0.973, 0.98, 0.988);
  const BG_INDIGO_SOFT = rgb(0.933, 0.949, 1.0);
  const BG_EMERALD_SOFT = rgb(0.925, 0.992, 0.96);

  const pages: PDFPage[] = [];

  const drawRibbons = (p: PDFPage): void => {
    p.drawRectangle({ x: 0, y: PAGE_H - 6, width: PAGE_W * 0.72, height: 6, color: INDIGO });
    p.drawRectangle({ x: PAGE_W * 0.72, y: PAGE_H - 6, width: PAGE_W * 0.28, height: 6, color: EMERALD });
    p.drawRectangle({ x: 0, y: 0, width: PAGE_W * 0.72, height: 5, color: INDIGO });
    p.drawRectangle({ x: PAGE_W * 0.72, y: 0, width: PAGE_W * 0.28, height: 5, color: EMERALD });
  };

  const createPage = (isFirst: boolean): { page: PDFPage; y: number } => {
    const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    drawRibbons(page);

    let y = PAGE_H - 28;

    if (isFirst) {
      const headerTop = y;
      if (logoImg && logoPng) {
        const targetH = 30;
        const targetW = Math.min(165, (logoPng.width / logoPng.height) * targetH);
        page.drawImage(logoImg, {
          x: MARGIN_X,
          y: headerTop - targetH + 4,
          width: targetW,
          height: targetH,
        });
      } else {
        page.drawText(toWinAnsiSafe(agency.tradeName || agency.legalName || 'APXIO'), {
          x: MARGIN_X,
          y: headerTop - 10,
          size: 15,
          font: fontBold,
          color: INDIGO,
        });
      }

      const rightLines: Array<{ text: string; size: number; font: PDFFont; color: ReturnType<typeof rgb> }> = [
        { text: toWinAnsiSafe(deptLabel).toUpperCase(), size: 7.5, font: fontBold, color: INDIGO },
        { text: toWinAnsiSafe(agency.legalName || 'Apxio PeopleTech Private Limited'), size: 10, font: fontBold, color: SLATE_900 },
        {
          text: toWinAnsiSafe(
            [agency.gstin ? `GSTIN: ${agency.gstin}` : '', agency.hrEmail].filter(Boolean).join('  |  ')
          ),
          size: 7.5,
          font: fontRegular,
          color: SLATE_500,
        },
      ];
      let ry = headerTop - 2;
      rightLines.forEach((rl) => {
        const w = rl.font.widthOfTextAtSize(rl.text, rl.size);
        page.drawText(rl.text, { x: PAGE_W - MARGIN_X - w, y: ry, size: rl.size, font: rl.font, color: rl.color });
        ry -= rl.size + 3;
      });

      y = headerTop - 42;
      page.drawLine({
        start: { x: MARGIN_X, y },
        end: { x: PAGE_W - MARGIN_X, y },
        thickness: 1,
        color: BORDER,
      });
      y -= 14;

      const bannerH = subtitle ? 38 : 26;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - bannerH,
        width: CONTENT_W,
        height: bannerH,
        color: BG_SOFT,
        borderColor: BORDER,
        borderWidth: 0.75,
      });
      page.drawRectangle({
        x: MARGIN_X,
        y: y - bannerH,
        width: 3.5,
        height: bannerH,
        color: INDIGO,
      });
      page.drawText(toWinAnsiSafe(title).toUpperCase(), {
        x: MARGIN_X + 12,
        y: y - 15,
        size: 11.5,
        font: fontBold,
        color: SLATE_900,
      });
      if (subtitle) {
        page.drawText(toWinAnsiSafe(subtitle).slice(0, 105), {
          x: MARGIN_X + 12,
          y: y - 28,
          size: 7.5,
          font: fontBold,
          color: SLATE_500,
        });
      }
      y -= bannerH + 12;

      const effectiveGrid: Array<{ label: string; value: string; mono?: boolean }> =
        metaGrid && metaGrid.length > 0
          ? metaGrid
          : metaRows.map(([k, v]) => ({ label: k, value: v }));

      if (effectiveGrid.length > 0) {
        const cols = effectiveGrid.length === 3 ? 3 : 2;
        const cellW = CONTENT_W / cols;
        const cellH = 30;
        for (let i = 0; i < effectiveGrid.length; i += cols) {
          for (let c = 0; c < cols; c += 1) {
            const cell = effectiveGrid[i + c];
            if (!cell) continue;
            const cx = MARGIN_X + c * cellW;
            page.drawRectangle({
              x: cx,
              y: y - cellH,
              width: cellW,
              height: cellH,
              color: rgb(1, 1, 1),
              borderColor: BORDER,
              borderWidth: 0.6,
            });
            page.drawText(toWinAnsiSafe(cell.label).toUpperCase(), {
              x: cx + 7,
              y: y - 11,
              size: 6.5,
              font: fontBold,
              color: SLATE_500,
            });
            const valFont = cell.mono ? fontMono : fontBold;
            page.drawText(toWinAnsiSafe(cell.value).slice(0, cols === 3 ? 28 : 42), {
              x: cx + 7,
              y: y - 23,
              size: 8.2,
              font: valFont,
              color: SLATE_900,
            });
          }
          y -= cellH;
        }
        y -= 12;
      }
    } else {
      page.drawText(`${toWinAnsiSafe(title).toUpperCase()} - Continued`, {
        x: MARGIN_X,
        y: y - 4,
        size: 8,
        font: fontBold,
        color: SLATE_500,
      });
      page.drawLine({
        start: { x: MARGIN_X, y: y - 12 },
        end: { x: PAGE_W - MARGIN_X, y: y - 12 },
        thickness: 0.6,
        color: BORDER,
      });
      y -= 26;
    }

    return { page, y };
  };

  let { page, y } = createPage(true);

  const ensureSpace = (needed: number): void => {
    if (y - needed < MIN_Y) {
      ({ page, y } = createPage(false));
    }
  };

  const rawLines = String(bodyText ?? '').split(/\r?\n/);
  let pipeRows: string[][] = [];

  const flushPipeTable = (): void => {
    if (pipeRows.length === 0) return;
    const filtered = pipeRows.filter((r) => !r.every((c) => c.replace(/-/g, '').replace(/:/g, '').trim() === ''));
    if (filtered.length === 0) {
      pipeRows = [];
      return;
    }

    const colCount = Math.max(2, ...filtered.map((r) => r.length));
    const isTwoColMeta =
      colCount === 2 && !/^(field|component|particulars|item)/i.test(filtered[0][0].replace(/\*/g, '').trim());

    const colWidths =
      colCount === 2
        ? [CONTENT_W * 0.35, CONTENT_W * 0.65]
        : Array.from({ length: colCount }, () => CONTENT_W / colCount);

    filtered.forEach((row, rIdx) => {
      const isHeader = !isTwoColMeta && rIdx === 0;
      const cellWrapped = row.map((cell, ci) =>
        wrapRichText(
          cell,
          isHeader ? fontBold : fontRegular,
          fontBold,
          isHeader ? 8 : 8.2,
          (colWidths[ci] ?? colWidths[0]) - 12
        )
      );
      const maxLines = Math.max(1, ...cellWrapped.map((w) => w.length));
      const rowH = maxLines * 11.5 + 9;
      ensureSpace(rowH + 4);

      let cx = MARGIN_X;
      for (let ci = 0; ci < colCount; ci += 1) {
        const cw = colWidths[ci] ?? colWidths[0];
        const fill = isHeader ? BG_INDIGO_SOFT : isTwoColMeta && ci === 0 ? BG_SOFT : rgb(1, 1, 1);
        page.drawRectangle({
          x: cx,
          y: y - rowH,
          width: cw,
          height: rowH,
          color: fill,
          borderColor: BORDER,
          borderWidth: 0.6,
        });
        const linesForCell = cellWrapped[ci] ?? [];
        let cy = y - 13;
        linesForCell.forEach((wl) => {
          drawRichLine(
            page,
            wl,
            cx + 6,
            cy,
            isHeader || (isTwoColMeta && ci === 0) ? fontBold : fontRegular,
            fontBold,
            isHeader ? 8 : 8.2,
            isHeader ? INDIGO : SLATE_800
          );
          cy -= 11.5;
        });
        cx += cw;
      }
      y -= rowH;
    });

    y -= 8;
    pipeRows = [];
  };

  rawLines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (idx === 0 && trimmed === trimmed.toUpperCase() && trimmed.length > 8 && !trimmed.startsWith('|')) {
      return;
    }
    if (/^={6,}$/.test(trimmed) || /^-{8,}$/.test(trimmed)) {
      flushPipeTable();
      return;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 3) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      pipeRows.push(cells);
      return;
    }
    flushPipeTable();

    if (!trimmed) {
      y -= 5;
      return;
    }

    if (trimmed.startsWith('>')) {
      const content = trimmed.replace(/^>\s*/, '');
      const wrapped = wrapRichText(content, fontRegular, fontBold, 8.5, CONTENT_W - 22);
      const boxH = wrapped.length * 12.5 + 12;
      ensureSpace(boxH + 6);
      page.drawRectangle({
        x: MARGIN_X,
        y: y - boxH,
        width: CONTENT_W,
        height: boxH,
        color: BG_INDIGO_SOFT,
        borderColor: BORDER,
        borderWidth: 0.5,
      });
      page.drawRectangle({
        x: MARGIN_X,
        y: y - boxH,
        width: 3,
        height: boxH,
        color: INDIGO,
      });
      let cy = y - 14;
      wrapped.forEach((wl) => {
        drawRichLine(page, wl, MARGIN_X + 11, cy, fontRegular, fontBold, 8.5, SLATE_800);
        cy -= 12.5;
      });
      y -= boxH + 7;
      return;
    }

    if (/^\[\s?\]\s+/.test(trimmed)) {
      const content = trimmed.replace(/^\[\s?\]\s+/, '');
      const wrapped = wrapRichText(content, fontRegular, fontBold, 8.6, CONTENT_W - 18);
      ensureSpace(wrapped.length * 12.5 + 4);
      page.drawRectangle({
        x: MARGIN_X + 2,
        y: y - 8,
        width: 8,
        height: 8,
        borderColor: SLATE_500,
        borderWidth: 0.8,
        color: rgb(1, 1, 1),
      });
      wrapped.forEach((wl) => {
        drawRichLine(page, wl, MARGIN_X + 16, y - 7, fontRegular, fontBold, 8.6, SLATE_800);
        y -= 12.5;
      });
      y -= 2;
      return;
    }

    const stripped = trimmed.replace(/\*\*/g, '');
    const isSectionHeading =
      (trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length > 4 && !trimmed.slice(2, -2).includes('**')) ||
      /^(CLAUSE\s+\d+|ANNEXURE\s+[A-Z]|\d+\.\s+[A-Z][A-Z\s&/(),.:-]{3,}|REVISED\s+[A-Z\s&]+|TO WHOMSOEVER IT MAY CONCERN)$/.test(
        stripped
      );
    if (isSectionHeading) {
      const wrapped = wrapRichText(stripped, fontBold, fontBold, 9.5, CONTENT_W);
      ensureSpace(wrapped.length * 13.5 + 10);
      y -= 4;
      wrapped.forEach((wl) => {
        drawRichLine(page, wl, MARGIN_X, y - 8, fontBold, fontBold, 9.5, INDIGO);
        y -= 13.5;
      });
      y -= 3;
      return;
    }

    if (trimmed.startsWith('•') || trimmed.startsWith('- ')) {
      const content = trimmed.replace(/^[•\-]\s*/, '');
      const wrapped = wrapRichText(content, fontRegular, fontBold, 8.8, CONTENT_W - 14);
      ensureSpace(wrapped.length * 12.5 + 3);
      page.drawCircle({ x: MARGIN_X + 5, y: y - 4.5, size: 1.8, color: INDIGO });
      wrapped.forEach((wl) => {
        drawRichLine(page, wl, MARGIN_X + 13, y - 7.5, fontRegular, fontBold, 8.8, SLATE_800);
        y -= 12.5;
      });
      y -= 2;
      return;
    }

    const wrapped = wrapRichText(trimmed, fontRegular, fontBold, 9, CONTENT_W);
    ensureSpace(wrapped.length * 13 + 5);
    wrapped.forEach((wl) => {
      drawRichLine(page, wl, MARGIN_X, y - 8, fontRegular, fontBold, 9, SLATE_800);
      y -= 13;
    });
    y -= 4;
  });
  flushPipeTable();

  if (includeSignatoryBlock) {
    const sigBlockH = sealImg ? 92 : 68;
    ensureSpace(sigBlockH + (clickwrap ? 36 : 0) + 12);
    y -= 8;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 0.7,
      color: BORDER,
    });
    y -= 14;

    const sigTop = y;
    page.drawText(toWinAnsiSafe(`For ${agency.legalName || 'Apxio PeopleTech Private Limited'}`), {
      x: MARGIN_X,
      y: sigTop,
      size: 8.5,
      font: fontBold,
      color: SLATE_500,
    });

    if (sealImg && sealPng) {
      const targetH = 58;
      const targetW = Math.min(200, (sealPng.width / sealPng.height) * targetH);
      page.drawImage(sealImg, {
        x: MARGIN_X,
        y: sigTop - targetH - 6,
        width: targetW,
        height: targetH,
      });
    } else {
      page.drawText('Authorized Signatory & Official HR Seal', {
        x: MARGIN_X,
        y: sigTop - 32,
        size: 8,
        font: fontMono,
        color: SLATE_500,
      });
    }

    const rightSigLines: Array<{ text: string; size: number; font: PDFFont; color: ReturnType<typeof rgb> }> = [
      { text: toWinAnsiSafe(agency.signatoryName || 'Authorized HR Signatory'), size: 9.5, font: fontBold, color: SLATE_900 },
      { text: toWinAnsiSafe(agency.signatoryTitle || 'Head - Human Resources'), size: 8.2, font: fontRegular, color: SLATE_500 },
      { text: 'VERIFIED DIGITAL HR RECORD', size: 7.8, font: fontBold, color: EMERALD },
      { text: toWinAnsiSafe(`Verify: ${agency.hrEmail || 'hr@apxio.in'}`), size: 7.5, font: fontRegular, color: SLATE_500 },
    ];
    let sry = sigTop - 4;
    rightSigLines.forEach((rl) => {
      const w = rl.font.widthOfTextAtSize(rl.text, rl.size);
      page.drawText(rl.text, { x: PAGE_W - MARGIN_X - w, y: sry, size: rl.size, font: rl.font, color: rl.color });
      sry -= rl.size + 4;
    });

    y = sigTop - (sealImg ? 70 : 48);

    if (clickwrap) {
      const badgeTxt = toWinAnsiSafe(
        `[OK] DIGITALLY ACKNOWLEDGED VIA APXIO CLICKWRAP e-SIGN | Signer: ${clickwrap.signerName} (${clickwrap.empCodeOrRef}) | UTC: ${clickwrap.signedAtIso} | Hash: ${clickwrap.auditHash}`
      );
      const bWrap = wrapRichText(badgeTxt, fontRegular, fontBold, 7.2, CONTENT_W - 14);
      const bh = bWrap.length * 10 + 10;
      ensureSpace(bh + 6);
      page.drawRectangle({
        x: MARGIN_X,
        y: y - bh,
        width: CONTENT_W,
        height: bh,
        color: BG_EMERALD_SOFT,
        borderColor: EMERALD,
        borderWidth: 0.7,
      });
      let by = y - 12;
      bWrap.forEach((wl) => {
        drawRichLine(page, wl, MARGIN_X + 7, by, fontRegular, fontBold, 7.2, SLATE_800);
        by -= 10;
      });
      y -= bh + 10;
    }
  }

  if (acceptanceBox) {
    const declWrap = wrapRichText(acceptanceBox.declaration, fontRegular, fontBold, 8, CONTENT_W - 18);
    const boxH = 22 + declWrap.length * 11 + 38;
    ensureSpace(boxH + 10);
    page.drawRectangle({
      x: MARGIN_X,
      y: y - boxH,
      width: CONTENT_W,
      height: boxH,
      color: BG_SOFT,
      borderColor: BORDER,
      borderWidth: 0.75,
    });
    let ay = y - 14;
    page.drawText(toWinAnsiSafe(acceptanceBox.heading), {
      x: MARGIN_X + 9,
      y: ay,
      size: 9,
      font: fontBold,
      color: SLATE_900,
    });
    ay -= 13;
    declWrap.forEach((wl) => {
      drawRichLine(page, wl, MARGIN_X + 9, ay, fontRegular, fontBold, 8, SLATE_500);
      ay -= 11;
    });
    ay -= 6;
    const gridCells = [
      { label: acceptanceBox.signatureLabel, val: '' },
      { label: acceptanceBox.idLabel, val: acceptanceBox.idValue },
      { label: 'Date & Place of Signing', val: `____/____/______ | ${acceptanceBox.state}` },
    ];
    const cw = (CONTENT_W - 18) / 3;
    gridCells.forEach((gc, ci) => {
      const gx = MARGIN_X + 9 + ci * cw;
      page.drawRectangle({
        x: gx,
        y: ay - 26,
        width: cw,
        height: 26,
        color: rgb(1, 1, 1),
        borderColor: BORDER,
        borderWidth: 0.5,
      });
      page.drawText(toWinAnsiSafe(gc.label).toUpperCase(), {
        x: gx + 5,
        y: ay - 9,
        size: 6,
        font: fontBold,
        color: SLATE_500,
      });
      if (gc.val) {
        page.drawText(toWinAnsiSafe(gc.val).slice(0, 26), {
          x: gx + 5,
          y: ay - 20,
          size: 7.6,
          font: fontBold,
          color: SLATE_900,
        });
      }
    });
    y -= boxH + 8;
  }

  const cleanField = (v?: string): string => {
    const t = (v ?? '').trim();
    return t && !t.startsWith('\u005B') ? t : '';
  };
  const addrParts = cleanField(agency.registeredOfficeAddress)
    ? [cleanField(agency.registeredOfficeAddress)]
    : [
        cleanField(agency.address1),
        [cleanField(agency.city), cleanField(agency.pincode)].filter(Boolean).join(' - '),
      ].filter(Boolean);
  const leftFooter = toWinAnsiSafe(
    [agency.legalName, addrParts.length > 0 ? `Regd. Office: ${addrParts.join(', ')}` : '']
      .filter(Boolean)
      .join(' | ')
  );
  const rightMeta = toWinAnsiSafe(
    [cleanField(agency.cin) ? `CIN: ${cleanField(agency.cin)}` : '', footerRef || agency.hrEmail]
      .filter(Boolean)
      .join(' | ')
  );

  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: FOOTER_Y + 18 },
      end: { x: PAGE_W - MARGIN_X, y: FOOTER_Y + 18 },
      thickness: 0.6,
      color: BORDER,
    });
    p.drawText(leftFooter.slice(0, 88), {
      x: MARGIN_X,
      y: FOOTER_Y + 7,
      size: 6.8,
      font: fontRegular,
      color: SLATE_500,
    });
    const pageTxt = `${rightMeta.slice(0, 48)}  |  Page ${idx + 1} of ${totalPages}`;
    const pw = fontBold.widthOfTextAtSize(pageTxt, 6.8);
    p.drawText(pageTxt, {
      x: PAGE_W - MARGIN_X - pw,
      y: FOOTER_Y + 7,
      size: 6.8,
      font: fontBold,
      color: SLATE_500,
    });
  });

  return pdfDoc.save();
};
