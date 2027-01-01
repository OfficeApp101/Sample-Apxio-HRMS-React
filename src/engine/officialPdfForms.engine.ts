// ============================================================================
// Official Government PDF Form Filler (`pdf-lib`)
// Loads blank statutory PDFs from `public/forms/` and pre-fills employee data
// at verified exact cell coordinates (zero company letterhead / stamp).
// Flattens AcroForms (Form III) so every browser/printer renders values accurately.
// ============================================================================

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  JoiningKitDocKey,
} from '../types/hrms.types';
import { AGENCY_PROFILE, getTodayIso } from '../config/statutory.config';
import { openBrandedPrintWindow } from './brandedPrint.engine';
import { buildJoiningKitFilename } from './fileNaming';
import {
  buildStructuredJoiningKitFormHtml,
  type JoiningKitClickwrapLike,
} from './joiningKitPrint.engine';

export interface OfficialPdfFillParams {
  docKey: JoiningKitDocKey;
  associate: Associate;
  clients: ClientAccount[];
  agency?: AgencyProfile;
  clickwrap?: JoiningKitClickwrapLike | null;
}

const fmtDmy = (iso?: string | null): string => {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

const safeAscii = (raw?: string | number | null): string =>
  String(raw ?? '')
    .replace(/\uFFFD/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const calcAge = (dobIso?: string): string => {
  if (!dobIso) return '';
  const d = new Date(`${dobIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const mDiff = now.getMonth() - d.getMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d.getDate())) age -= 1;
  return age > 0 && age < 120 ? String(age) : '';
};

const drawField = (
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  size = 8.2,
  maxChars = 46
): void => {
  const clean = safeAscii(text).slice(0, maxChars);
  if (!clean) return;
  page.drawText(clean, {
    x,
    y,
    size,
    font,
    color: rgb(0.05, 0.1, 0.35),
  });
};

const stampClickwrapFooter = (
  page: PDFPage,
  font: PDFFont,
  cw?: JoiningKitClickwrapLike | null
): void => {
  if (!cw || cw.status === 'Re-Sign Requested' || (!cw.signedAtIso && !cw.signedAt)) return;
  const who = safeAscii(cw.signedByName || cw.signerName || 'Employee');
  const rawTs = cw.signedAtIso || cw.signedAt || '';
  const ts = rawTs.includes('T') ? `${rawTs.slice(0, 16).replace('T', ' ')} UTC` : rawTs;
  const ver = cw.version ? `v${cw.version}` : 'v1';
  const hash = cw.auditHash ? ` | ${cw.auditHash}` : '';
  const line = `e-Signed (${ver}) by ${who} on ${ts}${hash}`;
  page.drawText(safeAscii(line).slice(0, 95), {
    x: 22,
    y: 4,
    size: 6.8,
    font,
    color: rgb(0.05, 0.38, 0.16),
  });
};

const PDF_TEMPLATE_URLS: Partial<Record<JoiningKitDocKey, string>> = {
  form11: '/forms/form11.pdf',
  form2: '/forms/form2.pdf',
  formF: '/forms/formIII.pdf',
  esicForm1: '/forms/esicForm1.pdf',
};

const fillForm11Pdf = async (
  bytes: ArrayBuffer,
  params: OfficialPdfFillParams
): Promise<Uint8Array> => {
  const { associate: asc, clickwrap } = params;
  const agency = params.agency ?? AGENCY_PROFILE;
  const pdfDoc = await PDFDocument.load(bytes);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const page = pdfDoc.getPages()[0];
  const idRef = asc.empCode || asc.applicationRef || '';
  const dobDmy = fmtDmy(asc.dob);
  const dobParts = dobDmy.split('/');
  const dojDmy = fmtDmy(asc.joiningDate);
  const todayDmy = fmtDmy(getTodayIso());
  const hasSpouse = asc.familyMembers.some((f) => f.relationship === 'Spouse');
  const uanDigits = (asc.uanNumber || '').replace(/\D/g, '');
  const hasPriorPf = uanDigits.length === 12 || asc.engagementType === 'Transfer';
  const bankFull = asc.bankAccountNumber?.trim()
    ? asc.bankAccountNumber.trim()
    : asc.bankAccountLast4
    ? `XXXX-XXXX-${asc.bankAccountLast4}`
    : '';

  // Top-right header underlines: Emp Code (y=780.7), Company (y=757.2)
  drawField(page, font, idRef, 422, 781.5, 8.2, 24);
  drawField(page, font, agency.legalName, 418, 758, 7.2, 34);

  // Main 11-row table (exact right column x=365..576)
  drawField(page, font, asc.fullName, 369, 714.5, 8.2, 34); // Row 1: Name
  drawField(page, font, asc.fatherOrSpouseName || '', 369, 694, 8.2, 34); // Row 2: Father/Spouse
  if (asc.fatherOrSpouseName) {
    drawField(page, font, 'X', hasSpouse ? 202.5 : 122, 697.5, 7.5, 2); // Tick ( ) in Row 2
  }
  // Row 3: DOB split into 3 exact cells (365..436 | 436..488 | 488..576)
  if (dobParts.length === 3) {
    drawField(page, font, dobParts[0], 392, 673, 8.5, 4);
    drawField(page, font, dobParts[1], 455, 673, 8.5, 4);
    drawField(page, font, dobParts[2], 518, 673, 8.5, 6);
  }
  drawField(page, font, asc.gender, 369, 657, 8.2, 16); // Row 4: Gender
  drawField(page, font, hasSpouse ? 'Married' : 'Unmarried', 369, 642, 8.2, 18); // Row 5: Marital Status
  drawField(page, font, asc.email || '', 369, 627, 7.6, 36); // Row 6a: Email
  drawField(page, font, asc.mobileNumber || '', 369, 611, 8.2, 16); // Row 6b: Mobile

  // Row 7 & 8: Exact printed Yes [443..453] / No [522..532] checkboxes
  drawField(page, font, 'X', hasPriorPf ? 445.5 : 524.5, 598, 8.2, 2);
  drawField(page, font, 'X', hasPriorPf && asc.epsEligible ? 445.5 : 524.5, 584, 8.2, 2);

  // Row 9: Prior PF particulars
  if (hasPriorPf) {
    drawField(page, font, asc.uanNumber || '', 369, 557.5, 8.2, 16); // Row 9a: UAN
    if (asc.previousVendorName) {
      drawField(page, font, asc.previousVendorName, 426, 540, 6.8, 16); // Row 9b: EST.CODE cell
    }
  }

  // Row 10: International Worker Yes/No checkboxes + Country
  drawField(page, font, 'X', asc.isInternationalWorker ? 445.5 : 524.5, 476, 8.2, 2);
  drawField(page, font, asc.isInternationalWorker ? '' : 'India', 369, 464, 8.2, 22);

  // Row 11: KYC Details
  drawField(
    page,
    font,
    `${bankFull}${asc.ifscCode ? ` / ${asc.ifscCode}` : ''}`,
    369,
    411.5,
    7.6,
    36
  );
  drawField(page, font, asc.aadhaarMasked || '', 369, 392.5, 8.2, 22);
  drawField(page, font, asc.panNumber || '', 369, 373.5, 8.2, 16);

  // Undertaking Date & Place
  drawField(page, font, todayDmy, 100, 263, 8, 16);
  drawField(page, font, asc.location || asc.state, 100, 250, 8, 28);

  // Employer Declaration A): Name (167..237), DOJ (280..340), PF No (460..556)
  drawField(page, font, asc.fullName, 168, 229, 6.6, 14);
  drawField(page, font, dojDmy, 281, 229, 7.4, 12);
  drawField(page, font, idRef, 462, 229, 7.6, 18);

  // Employer Declaration B): UAN (304..345) & KYC checkboxes (x=88)
  if (!hasPriorPf && asc.uanNumber) {
    drawField(page, font, asc.uanNumber, 304, 204, 7.6, 16);
  }
  drawField(page, font, 'X', 88, uanDigits.length === 12 ? 141.2 : 166.2, 8, 2);

  // Employer Declaration C): checkbox (x=88, y=79.8)
  if (hasPriorPf && uanDigits.length === 12) {
    drawField(page, font, 'X', 88, 79.8, 8, 2);
  }

  // Bottom Employer Date (exact label at x=41..57, y=28.2)
  drawField(page, font, todayDmy, 64, 28.5, 8, 16);

  stampClickwrapFooter(page, font, clickwrap);
  return pdfDoc.save();
};

const fillForm2Pdf = async (
  bytes: ArrayBuffer,
  params: OfficialPdfFillParams
): Promise<Uint8Array> => {
  const { associate: asc, clickwrap } = params;
  const agency = params.agency ?? AGENCY_PROFILE;
  const pdfDoc = await PDFDocument.load(bytes);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();
  const p1 = pages[0];
  const p2 = pages[1];
  const hasSpouse = asc.familyMembers.some((f) => f.relationship === 'Spouse');
  const todayDmy = fmtDmy(getTodayIso());

  // Split full name into First/Middle vs Surname so it aligns cleanly with the 3 sub-labels
  const nameParts = safeAscii(asc.fullName).toUpperCase().split(' ').filter(Boolean);
  const firstName = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : nameParts[0] ?? '';
  const surname = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';

  drawField(p1, font, firstName, 204, 657.5, 8.2, 18);
  drawField(p1, font, (asc.fatherOrSpouseName || '').toUpperCase(), 306, 657.5, 8, 26);
  drawField(p1, font, surname, 476, 657.5, 8.2, 12);

  drawField(p1, font, fmtDmy(asc.dob), 154, 629.5, 8.2, 14);
  drawField(p1, font, asc.uanNumber || asc.empCode || '', 302, 629.5, 8.2, 24);
  drawField(p1, font, asc.gender.toUpperCase(), 188, 611.2, 8.2, 12);
  drawField(p1, font, hasSpouse ? 'MARRIED' : 'UNMARRIED', 356, 611.2, 8.2, 14);
  drawField(
    p1,
    font,
    asc.residentialAddress || `${asc.location}, ${asc.state}`,
    210,
    593,
    7.8,
    50
  );

  // Part A (EPF) Nominees table (R2 starts at y=441, step 13.5)
  const epfNoms = asc.familyMembers.filter((f) => f.isNominee);
  const nomList = (epfNoms.length > 0 ? epfNoms : asc.familyMembers).slice(0, 6);
  nomList.forEach((f, idx) => {
    const y = 441 - idx * 13.5;
    drawField(p1, font, f.name, 88, y, 7.2, 14);
    drawField(p1, font, asc.location || asc.state, 161, y, 7, 11);
    drawField(p1, font, f.relationship, 224, y, 7.2, 12);
    drawField(p1, font, fmtDmy(f.dob), 290, y, 6.8, 10);
    drawField(p1, font, f.isNominee ? `${f.nomineePercent}%` : '', 345, y, 7.4, 8);
  });

  // Part B (EPS) Family Particulars table (R2 starts at y=141.5, step 13.0)
  asc.familyMembers.slice(0, 6).forEach((f, idx) => {
    const y = 141.5 - idx * 13;
    drawField(p1, font, String(idx + 1), 98, y, 7.2, 4);
    drawField(p1, font, `${f.name}, ${asc.location || asc.state}`, 125, y, 7.2, 32);
    drawField(p1, font, calcAge(f.dob) || fmtDmy(f.dob), 302, y, 7.2, 10);
    drawField(p1, font, f.relationship, 355, y, 7.2, 18);
  });

  // Page 2 Certificate by Employer
  if (p2) {
    drawField(p2, font, todayDmy, 114, 437.5, 8, 14);
    drawField(p2, font, asc.fullName, 116, 295, 8, 34);
    drawField(p2, font, todayDmy, 116, 198, 8, 14);
    drawField(p2, font, asc.location || agency.city, 358, 133.5, 8, 22);
    drawField(p2, font, agency.legalName, 90, 108, 7.6, 40);
    drawField(p2, font, `${agency.address1}, ${agency.city} - ${agency.pincode}`, 90, 97, 7, 44);
    drawField(p2, font, todayDmy, 358, 115, 8, 14);
    stampClickwrapFooter(p2, font, clickwrap);
  }
  stampClickwrapFooter(p1, font, clickwrap);
  return pdfDoc.save();
};

const fillFormIIIPdf = async (
  bytes: ArrayBuffer,
  params: OfficialPdfFillParams
): Promise<Uint8Array> => {
  const { associate: asc, clients, clickwrap } = params;
  const agency = params.agency ?? AGENCY_PROFILE;
  const cli = clients.find((c) => c.id === asc.clientId) ?? clients[0];
  const pdfDoc = await PDFDocument.load(bytes);
  const form = pdfDoc.getForm();
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const setTxt = (name: string, val?: string | null): void => {
    try {
      const f = form.getTextField(name);
      const clean = safeAscii(val);
      if (clean) f.setText(clean);
    } catch {
      // Field not present
    }
  };

  const hasSpouse = asc.familyMembers.some((f) => f.relationship === 'Spouse');
  const todayDmy = fmtDmy(getTodayIso());
  const idRef = asc.empCode || asc.applicationRef || '';

  setTxt('t_type', 'Nomination');
  setTxt('e_name', asc.fullName);
  setTxt('e_father', asc.fatherOrSpouseName || '');
  setTxt('e_dob', fmtDmy(asc.dob));
  setTxt('e_uan', asc.uanNumber || '');
  setTxt('e_sex', asc.gender);
  setTxt('e_mar', hasSpouse ? 'Married' : 'Unmarried');
  setTxt('e_dept', `${cli?.name ?? asc.clientName} - ${asc.location}`);
  setTxt('e_post', `${asc.role} (${idRef})`);
  setTxt('e_doa', fmtDmy(asc.joiningDate));
  setTxt('a_vil', asc.residentialAddress || asc.location);
  setTxt('a_dist', asc.location);
  setTxt('a_state', asc.state);
  setTxt('a_mail', asc.email || '');
  setTxt('a_mob', asc.mobileNumber || '');
  setTxt('to', `${agency.legalName}, ${agency.address1}, ${agency.city}, ${agency.state} - ${agency.pincode}`);
  setTxt('p_name', asc.fullName);

  const noms = asc.familyMembers.filter((f) => f.isNominee);
  const list = (noms.length > 0 ? noms : asc.familyMembers).slice(0, 4);
  list.forEach((f, idx) => {
    const n = idx + 1;
    setTxt(`n${n}_name`, `${f.name} (${asc.residentialAddress || asc.location})`);
    setTxt(`n${n}_rel`, f.relationship);
    setTxt(`n${n}_age`, calcAge(f.dob) || fmtDmy(f.dob));
    setTxt(`n${n}_sh`, f.isNominee ? `${f.nomineePercent}%` : '');
  });

  if (asc.familyMembers.length > 0) setTxt('dc1', 'X');
  else setTxt('dc2', 'X');
  setTxt('dc5', 'X');
  setTxt('place', asc.location || asc.state);
  setTxt('date', todayDmy);
  setTxt('er_date', todayDmy);
  setTxt('ack_date', todayDmy);

  // Bake AcroForm appearances & flatten so every browser/printer renders values identically
  try {
    form.updateFieldAppearances(font);
    form.flatten();
  } catch {
    // Fallback if viewer handles unflattened appearances
  }

  pdfDoc.getPages().forEach((pg) => stampClickwrapFooter(pg, font, clickwrap));
  return pdfDoc.save();
};

const fillEsicForm1Pdf = async (
  bytes: ArrayBuffer,
  params: OfficialPdfFillParams
): Promise<Uint8Array> => {
  const { associate: asc, clickwrap } = params;
  const agency = params.agency ?? AGENCY_PROFILE;
  const pdfDoc = await PDFDocument.load(bytes);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const p1 = pdfDoc.getPages()[0];
  const hasSpouse = asc.familyMembers.some((f) => f.relationship === 'Spouse');
  const todayDmy = fmtDmy(getTodayIso());
  const dobParts = fmtDmy(asc.dob).split('/');
  const dojParts = fmtDmy(asc.joiningDate).split('/');

  // Table 0 — Insured Person Particulars (Left: x=121..268)
  drawField(p1, font, asc.esicNumber || 'FRESH REGISTRATION', 124, 760, 7.8, 22);
  drawField(p1, font, asc.fullName.toUpperCase(), 124, 736, 7.8, 24);
  drawField(p1, font, asc.fatherOrSpouseName || '', 124, 708, 7.8, 24);
  // DOB cells: Day (121..139), Month (139..169), Year (169..186) at y=636
  if (dobParts.length === 3) {
    drawField(p1, font, dobParts[0], 124, 636, 7.5, 2);
    drawField(p1, font, dobParts[1], 148, 636, 7.5, 2);
    drawField(p1, font, dobParts[2].slice(-2), 172, 636, 7.5, 4);
  }
  // Circle exact printed M/U option for Marital Status & M/F option for Sex
  p1.drawCircle({
    x: hasSpouse ? 239.5 : 248.5,
    y: 657.2,
    size: 4.5,
    borderColor: rgb(0.05, 0.1, 0.35),
    borderWidth: 1.1,
  });
  p1.drawCircle({
    x: asc.gender === 'Female' ? 263.5 : 254.0,
    y: 640.0,
    size: 4.5,
    borderColor: rgb(0.05, 0.1, 0.35),
    borderWidth: 1.1,
  });
  drawField(p1, font, asc.residentialAddress || asc.location, 22, 602, 6.8, 24);
  drawField(p1, font, asc.residentialAddress || asc.location, 148, 602, 6.8, 24);
  drawField(p1, font, asc.mobileNumber || '', 104, 556.8, 6.2, 12);
  drawField(p1, font, asc.email || '', 22, 593.5, 6.2, 26);

  // Table 1 — Employer Particulars (Right: x=278..522)
  drawField(p1, font, agency.esicCode, 374, 754.5, 7.6, 20);
  // DOJ cells: Day (403..435), Month (435..481), Year (481..522) at y=714
  if (dojParts.length === 3) {
    drawField(p1, font, dojParts[0], 413, 714, 7.8, 4);
    drawField(p1, font, dojParts[1], 450, 714, 7.8, 4);
    drawField(p1, font, dojParts[2], 490, 714, 7.8, 6);
  }
  drawField(p1, font, agency.legalName, 283, 688, 7.4, 34);
  drawField(p1, font, `${agency.address1}, ${agency.city} - ${agency.pincode}`, 283, 676, 6.8, 38);

  // Table 4 — Nominee u/s 71 (y=467..480)
  const nom = asc.familyMembers.find((f) => f.isNominee) ?? asc.familyMembers[0];
  if (nom) {
    drawField(p1, font, nom.name, 22, 471, 7.6, 24);
    drawField(p1, font, nom.relationship, 172, 471, 7.6, 20);
    drawField(p1, font, asc.residentialAddress || `${asc.location}, ${asc.state}`, 319, 471, 7.2, 30);
  }

  // Table 5 — Family Particulars (Data starts at R2 y=254.9..264.9, exact 10.0 pt row height)
  asc.familyMembers.slice(0, 6).forEach((f, idx) => {
    const y = 257.5 - idx * 10;
    drawField(p1, font, String(idx + 1), 28, y, 7, 3);
    drawField(p1, font, f.name, 54, y, 7, 18);
    drawField(p1, font, fmtDmy(f.dob), 154, y, 6.8, 12);
    drawField(p1, font, f.relationship, 243, y, 7, 14);
    drawField(p1, font, 'Yes', 348, y, 7, 4);
    drawField(p1, font, asc.state, 483, y, 6.2, 10);
  });

  // Table 6 — Temporary Identity Card at bottom (exact cells)
  drawField(p1, font, asc.fullName, 96, 147, 7.4, 28);
  drawField(p1, font, asc.esicNumber || 'PENDING', 95, 129, 7, 12);
  drawField(p1, font, fmtDmy(asc.joiningDate), 175, 124, 6.6, 12);
  drawField(p1, font, `${agency.esicCode} - ${agency.legalName}`, 172, 80, 6.8, 26);
  drawField(p1, font, todayDmy, 46, 20, 7.2, 12);

  stampClickwrapFooter(p1, font, clickwrap);
  return pdfDoc.save();
};

export const openOfficialJoiningKitPdf = async (
  params: OfficialPdfFillParams
): Promise<void> => {
  const url = PDF_TEMPLATE_URLS[params.docKey];
  if (!url) {
    openBrandedPrintWindow(buildStructuredJoiningKitFormHtml(params));
    return;
  }

  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const bytes = await resp.arrayBuffer();

    let filledBytes: Uint8Array;
    if (params.docKey === 'form11') {
      filledBytes = await fillForm11Pdf(bytes, params);
    } else if (params.docKey === 'form2') {
      filledBytes = await fillForm2Pdf(bytes, params);
    } else if (params.docKey === 'formF') {
      filledBytes = await fillFormIIIPdf(bytes, params);
    } else {
      filledBytes = await fillEsicForm1Pdf(bytes, params);
    }

    const blob = new Blob([filledBytes as unknown as BlobPart], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);
    const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
    if (!win) {
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = buildJoiningKitFilename({ empCodeOrRef: params.associate.empCode || params.associate.applicationRef || 'FORM', fullName: params.associate.fullName, ext: 'pdf' });
      a.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 120_000);
  } catch {
    openBrandedPrintWindow(buildStructuredJoiningKitFormHtml(params));
  }
};
