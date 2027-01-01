// ============================================================================
// Official Statutory Joining Kit Forms — Auto-Filled from System Data
// Pure government-layout A4 forms (NO company letterhead, NO company stamp).
// Ready for direct Employee e-Sign / Print / Save as PDF:
//   • form11    -> Form 11 (EPFO Declaration Form — Para 25 / 34 & 57)
//   • form2     -> Form 2 (EPF & EPS Nomination / E-Nomination — Para 44)
//   • formF     -> Form III (Gratuity Nomination — CoSS 2020 Sec 55 / Rule 32)
//   • esicForm1 -> Form 1 & Form 1C (ESIC General Regulations, 2026)
//   • ndaBgv    -> Privacy Notice, NDA & BGV (DPDP Act 2023 Sec 7(i) & Sec 6)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  JoiningKitDocKey,
} from '../types/hrms.types';
import { AGENCY_PROFILE, getTodayIso } from '../config/statutory.config';
import { buildJoiningKitFilename } from './fileNaming';
import { escHtml as esc, getEsicLockLabel, inr, sumStructure } from './formatters';

export interface JoiningKitClickwrapLike {
  signedByName?: string;
  signerName?: string;
  signedAt?: string;
  signedAtIso?: string;
  acceptedAt?: string;
  auditHash?: string;
  version?: number;
  status?: string;
  ipOrDevice?: string;
}

export interface StructuredJoiningKitParams {
  docKey: JoiningKitDocKey;
  associate: Associate;
  clients: ClientAccount[];
  agency?: AgencyProfile;
  clickwrap?: JoiningKitClickwrapLike | null;
}


/** Converts YYYY-MM-DD to DD/MM/YYYY as required on Indian statutory forms */
const fmtDmy = (iso?: string | null): string => {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

const chk = (on: boolean): string => (on ? '&#9745;' : '&#9744;');

const FORM_TITLE_MAP: Record<JoiningKitDocKey, string> = {
  form2: 'Form 2',
  form11: 'Form 11',
  formF: 'Form III',
  esicForm1: 'Form 1 & Form 1C',
  ndaBgv: 'Privacy Notice, NDA & BGV',
};

const OFFICIAL_FORM_STYLES = `
  @page { size: A4 portrait; margin: 9mm 10mm; }
  * { box-sizing: border-box; }
  body {
    font-family: Arial, 'Liberation Sans', Helvetica, sans-serif;
    color: #000000;
    background: #ffffff;
    margin: 0;
    padding: 0;
    font-size: 9.5px;
    line-height: 1.32;
  }
  .toolbar {
    position: sticky; top: 0; z-index: 10;
    display: flex; justify-content: space-between; align-items: center;
    padding: 9px 16px; background: #111827; color: #f8fafc;
    border-bottom: 1px solid #374151;
    font-family: system-ui, -apple-system, sans-serif;
  }
  .toolbar button {
    background: #2563eb; color: #fff; border: 0; border-radius: 6px;
    padding: 6px 14px; font-weight: 700; font-size: 12px; cursor: pointer;
  }
  @media print {
    .toolbar { display: none !important; }
    .sheet { margin: 0 !important; padding: 0 !important; max-width: none !important; border: none !important; }
    .page-break { page-break-before: always; break-before: page; }
  }
  .sheet {
    max-width: 204mm;
    margin: 12px auto;
    padding: 10px 14px;
    background: #ffffff;
  }
  .gov-top {
    text-align: center;
    border-bottom: 1.5px solid #000;
    padding-bottom: 5px;
    margin-bottom: 6px;
  }
  .gov-top .top-right {
    display: flex; justify-content: space-between; align-items: flex-start;
    font-size: 8.8px; text-align: left; margin-bottom: 3px;
  }
  .gov-top h1 {
    margin: 1px 0;
    font-size: 12.5px;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .gov-top h2 {
    margin: 1px 0;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
  }
  .gov-top .sub {
    font-size: 8.6px;
    font-style: italic;
    margin-top: 1px;
  }
  .meta-strip {
    display: flex; justify-content: space-between; gap: 10px;
    font-size: 9px; font-weight: 700; margin-bottom: 5px;
  }
  table.stat {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 6px;
  }
  table.stat th, table.stat td {
    border: 1px solid #000000;
    padding: 3.5px 6px;
    text-align: left;
    vertical-align: top;
    font-size: 9.2px;
  }
  table.stat th {
    font-weight: 700;
    background: #f3f4f6;
  }
  table.stat td.num {
    width: 4.5%;
    text-align: center;
    font-weight: 700;
  }
  table.stat td.lbl {
    width: 43%;
    font-weight: 600;
  }
  table.stat td.val {
    width: 52.5%;
    font-weight: 700;
  }
  .sec-bar {
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    text-align: center;
    border: 1px solid #000;
    background: #f3f4f6;
    padding: 3px 6px;
    margin: 6px 0 4px;
  }
  .sec-left {
    text-align: left;
  }
  .para {
    font-size: 9px;
    margin: 3px 0;
    text-align: justify;
  }
  .para ol, .para ul {
    margin: 2px 0 3px 16px;
    padding: 0;
  }
  .para li {
    margin-bottom: 2px;
  }
  .chk-inline {
    display: inline-flex; align-items: center; gap: 4px; margin-right: 12px; font-weight: 700;
  }
  .sig-row {
    display: flex; justify-content: space-between; align-items: flex-end;
    margin-top: 14px; gap: 16px; font-size: 9.2px;
  }
  .sig-col {
    min-width: 185px;
  }
  .sig-col.right {
    text-align: right;
  }
  .sig-line {
    border-top: 1px solid #000;
    padding-top: 3px;
    margin-top: 22px;
    font-weight: 700;
  }
  .esign-note {
    margin-top: 6px;
    border: 1px solid #000;
    padding: 4px 7px;
    font-size: 8.5px;
    font-weight: 700;
  }
  .mono {
    font-family: 'Courier New', Courier, monospace;
  }
  .f11-head {
    position: relative;
    text-align: center;
    padding-bottom: 4px;
    margin-bottom: 4px;
  }
  .f11-right-meta {
    position: absolute;
    right: 0;
    top: 2px;
    text-align: left;
    font-size: 8.8px;
    line-height: 1.45;
  }
  .f11-sec-plain {
    text-align: center;
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    text-decoration: underline;
    margin: 7px 0 4px;
  }
  table.pf-sub {
    width: 100%;
    border-collapse: collapse;
    margin-top: 2px;
  }
  table.pf-sub td {
    border: 1px solid #000;
    padding: 2px 4px;
    text-align: center;
    font-size: 8px;
    font-weight: 700;
  }
`;

const buildClickwrapNote = (cw?: JoiningKitClickwrapLike | null): string => {
  if (!cw || cw.status === 'Re-Sign Requested' || (!cw.signedAtIso && !cw.signedAt && !cw.acceptedAt)) return '';
  const who = cw.signedByName || cw.signerName || 'Employee';
  const rawWhen = cw.signedAtIso || cw.signedAt || cw.acceptedAt || '';
  const when = rawWhen.includes('T') ? `${rawWhen.slice(0, 16).replace('T', ' ')} UTC` : rawWhen;
  const ver = cw.version ? ` (v${cw.version})` : '';
  const hash = cw.auditHash ? ` | Audit Hash: ${cw.auditHash}` : '';
  return `<div class="esign-note">e-Signed Electronically${ver} by: ${esc(who)}${when ? ` | Timestamp: ${esc(when)}` : ''}${esc(hash)}${cw.ipOrDevice ? ` | Ref: ${esc(cw.ipOrDevice)}` : ''}</div>`;
};

const renderOfficialFormPage = (
  params: StructuredJoiningKitParams,
  isFirstPage: boolean
): string => {
  const { docKey, associate: asc, clients, clickwrap } = params;
  const agency = params.agency ?? AGENCY_PROFILE;
  const cli = clients.find((c) => c.id === asc.clientId) ?? clients[0];
  const clientTitle = cli?.name ?? asc.clientName ?? '';
  const todayDmy = fmtDmy(getTodayIso());
  const dobDmy = fmtDmy(asc.dob);
  const dojDmy = fmtDmy(asc.joiningDate);
  const idRef = asc.empCode || asc.applicationRef || '';
  const gross = sumStructure(asc.salaryStructure);
  const hasSpouse = asc.familyMembers.some((f) => f.relationship === 'Spouse');
  const uanDigits = (asc.uanNumber || '').replace(/\D/g, '');
  const hasPriorPf = uanDigits.length === 12 || asc.engagementType === 'Transfer';
  const bankFull = asc.bankAccountNumber?.trim()
    ? asc.bankAccountNumber.trim()
    : asc.bankAccountLast4
    ? `XXXX-XXXX-${asc.bankAccountLast4}`
    : '';
  const employerFullAddr = `${agency.legalName}, ${agency.address1}, ${agency.city}, ${agency.state} - ${agency.pincode}`;
  const pageCls = isFirstPage ? 'sheet' : 'sheet page-break';

  // ==========================================================================
  // FORM 11 — 1:1 Official EPFO Declaration Form (Exact PDF Layout Replica)
  // ==========================================================================
  if (docKey === 'form11') {
    const isMale = asc.gender === 'Male';
    const isFemale = asc.gender === 'Female';
    const isTrans = asc.gender !== 'Male' && asc.gender !== 'Female';
    const isIw = Boolean(asc.isInternationalWorker);
    const hasApprovedUan = uanDigits.length === 12;

    return `<div class="${pageCls}">
      <div class="f11-head">
        <div class="f11-right-meta">
          <div><strong>Emp Code:</strong> <span class="mono">${esc(idRef)}</span></div>
          <div><strong>Company:</strong> ${esc(agency.legalName)}</div>
        </div>
        <div style="font-size:10px;font-weight:800">New Form No.11 - Declaration Form</div>
        <div style="font-size:8.4px">(To be retained by the employer for future reference)</div>
        <div style="font-size:11.5px;font-weight:800;margin-top:2px;letter-spacing:0.02em">EMPLOYEES' PROVIDENT FUND ORGANIZATION</div>
        <div style="font-size:8.6px;font-weight:700">Employees' Provident Funds Scheme, 1952 (Paragraph 34 &amp; 57) &amp; Employees' Pension Scheme, 1995 (Paragraph 24)</div>
        <div style="font-size:8.1px;font-style:italic">(Declaration by a person taking up employment in any establishment on which EPF Scheme, 1952 and/or EPS, 1995 is applicable)</div>
      </div>

      <table class="stat">
        <tr>
          <td class="num">1</td>
          <td class="lbl">Name of the member</td>
          <td class="val">${esc(asc.fullName)}</td>
        </tr>
        <tr>
          <td class="num">2</td>
          <td class="lbl">Father's Name (${chk(!hasSpouse && Boolean(asc.fatherOrSpouseName))}) &nbsp; Spouse's Name (${chk(hasSpouse && Boolean(asc.fatherOrSpouseName))})<br/><span style="font-weight:400;font-size:8px">(Please Tick Whichever Is Applicable)</span></td>
          <td class="val">${esc(asc.fatherOrSpouseName || '')}</td>
        </tr>
        <tr>
          <td class="num">3</td>
          <td class="lbl">Date of Birth (DD/MM/YYYY)</td>
          <td class="val mono">${esc(dobDmy)}</td>
        </tr>
        <tr>
          <td class="num">4</td>
          <td class="lbl">Gender: (Male / Female / Transgender)</td>
          <td class="val">
            <span class="chk-inline">${chk(isMale)} Male</span>
            <span class="chk-inline">${chk(isFemale)} Female</span>
            <span class="chk-inline">${chk(isTrans)} Transgender</span>
          </td>
        </tr>
        <tr>
          <td class="num">5</td>
          <td class="lbl">Marital Status (Married / Unmarried / Widow / Divorced)</td>
          <td class="val">
            <span class="chk-inline">${chk(hasSpouse)} Married</span>
            <span class="chk-inline">${chk(false)} Unmarried</span>
            <span class="chk-inline">${chk(false)} Widow</span>
            <span class="chk-inline">${chk(false)} Divorced</span>
          </td>
        </tr>
        <tr>
          <td class="num">6</td>
          <td class="lbl">(a) Email ID:<br/>(b) Mobile No:</td>
          <td class="val">
            (a) ${esc(asc.email || '')}<br/>
            (b) <span class="mono">${esc(asc.mobileNumber || '')}</span>
          </td>
        </tr>
        <tr>
          <td class="num">7*</td>
          <td class="lbl">Whether earlier a member of Employees' Provident Fund Scheme 1952</td>
          <td class="val">
            <span class="chk-inline">Yes ${chk(hasPriorPf)}</span>
            <span class="chk-inline">No ${chk(!hasPriorPf)}</span>
          </td>
        </tr>
        <tr>
          <td class="num">8*</td>
          <td class="lbl">Whether earlier a member of Employees' Pension Scheme, 1995</td>
          <td class="val">
            <span class="chk-inline">Yes ${chk(hasPriorPf && asc.epsEligible)}</span>
            <span class="chk-inline">No ${chk(!hasPriorPf || !asc.epsEligible)}</span>
          </td>
        </tr>
        <tr>
          <td class="num" rowspan="6">9</td>
          <td colspan="2" style="font-weight:700;font-size:8.4px">If response to any or both of (7) &amp; (8) above is yes, MANDATORY FILL UP THE (COLUMN 9)</td>
        </tr>
        <tr>
          <td class="lbl">a) Universal Account Number (UAN)</td>
          <td class="val mono">${esc(hasPriorPf ? asc.uanNumber : '')}</td>
        </tr>
        <tr>
          <td class="lbl">b) Previous PF a/c No</td>
          <td class="val" style="padding:2px 4px">
            <table class="pf-sub">
              <tr>
                <td style="width:14%">REGION</td>
                <td style="width:14%">OFFICE</td>
                <td style="width:26%">EST.CODE</td>
                <td style="width:16%">EXTN</td>
                <td style="width:30%">PF NO.</td>
              </tr>
              <tr>
                <td style="height:16px"></td>
                <td></td>
                <td class="mono">${esc(asc.previousVendorName ? asc.previousVendorName.slice(0, 12) : '')}</td>
                <td></td>
                <td></td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="lbl">c) Date of exit from previous employment (DD/MM/YYYY)</td>
          <td class="val mono"></td>
        </tr>
        <tr>
          <td class="lbl">d) Scheme Certificate No (if Issued)</td>
          <td class="val mono"></td>
        </tr>
        <tr>
          <td class="lbl">e) Pension Payment Order (PPO) No (if Issued)</td>
          <td class="val mono"></td>
        </tr>
        <tr>
          <td class="num" rowspan="4">10</td>
          <td class="lbl">a) International Worker:</td>
          <td class="val">
            <span class="chk-inline">${chk(isIw)} Yes</span>
            <span class="chk-inline">${chk(!isIw)} No</span>
          </td>
        </tr>
        <tr>
          <td class="lbl">b) If Yes, State Country Of Origin (India / Name of Other Country)</td>
          <td class="val">${esc(isIw ? '' : 'India')}</td>
        </tr>
        <tr>
          <td class="lbl">c) Passport No</td>
          <td class="val mono"></td>
        </tr>
        <tr>
          <td class="lbl">d) Validity Of Passport (DD/MM/YYYY) to (DD/MM/YYYY)</td>
          <td class="val mono"></td>
        </tr>
        <tr>
          <td class="num" rowspan="3">11</td>
          <td class="lbl"><strong>KYC Details:</strong> (attach Self attested copies of following KYCs) **<br/>a) Bank Account No. &amp; IFS code</td>
          <td class="val mono">${esc(bankFull)}${asc.ifscCode ? ` &nbsp;|&nbsp; ${esc(asc.ifscCode)}` : ''}</td>
        </tr>
        <tr>
          <td class="lbl">b) AADHAR Number (12 Digit / Masked)</td>
          <td class="val mono">${esc(asc.aadhaarMasked || '')}</td>
        </tr>
        <tr>
          <td class="lbl">c) Permanent Account Number (PAN), If available</td>
          <td class="val mono">${esc(asc.panNumber || '')}</td>
        </tr>
      </table>

      <div class="f11-sec-plain">UNDERTAKING</div>
      <div class="para">
        <ol>
          <li>Certified that the Particulars are true to the best of my Knowledge.</li>
          <li>I authorize EPFO to use my Aadhaar for verification / e-KYC purpose for service delivery.</li>
          <li>Kindly transfer the funds and service details, if applicable, from the previous PF account as declared above to the present P.F. Account. (The Transfer would be possible only if the identified KYC details approved by previous employer have been verified by present employer.)</li>
          <li>In case of changes in above details the same will be intimated to employer at the earliest.</li>
        </ol>
      </div>
      <div class="sig-row" style="margin-top:6px">
        <div class="sig-col">
          <strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span><br/>
          <strong>Place:</strong> ${esc(asc.location || asc.state)}
        </div>
        <div class="sig-col right">
          <div class="sig-line">Signature of Member</div>
        </div>
      </div>

      <div class="f11-sec-plain">DECLARATION BY PRESENT EMPLOYER</div>
      <div class="para">
        <strong>A)</strong> The member Mr./Ms./Mrs. <strong>${esc(asc.fullName)}</strong> has joined on <strong class="mono">${esc(dojDmy)}</strong> and has been allotted PF Number / Emp ID <strong class="mono">${esc(idRef)}</strong> (Est. Code: <span class="mono">${esc(agency.epfEstCode)}</span>).<br/>
        <strong>B)</strong> In case person was earlier not a member of EPF Scheme, 1952 and EPS, 1995: (Post allotment of UAN) The UAN Allotted for the member is <strong class="mono">${esc(!hasPriorPf ? asc.uanNumber || '____________________' : 'N/A')}</strong>.<br/>
        Please tick the Appropriate Option — The KYC details of the above member in the UAN database:<br/>
        <span class="chk-inline">${chk(!hasApprovedUan)} Have not been uploaded</span>
        <span class="chk-inline">${chk(false)} Have been uploaded but not approved</span>
        <span class="chk-inline">${chk(hasApprovedUan)} Have been uploaded and approved with DSC</span><br/>
        <strong>C)</strong> In case the person was earlier a member of EPF Scheme, 1952 and EPS, 1995: The above PF account number / UAN of the member as mentioned in (a) above has been tagged with his/her UAN / previous member ID as declared by member.<br/>
        Please Tick the Appropriate Option:<br/>
        <span class="chk-inline">${chk(hasPriorPf && hasApprovedUan)} The KYC details of the above member in the UAN database have been approved with Digital Signature Certificate and transfer request has been generated on portal.</span><br/>
        <span class="chk-inline">${chk(false)} As the DSC of establishment is not registered with EPFO the member has been informed to file physical claim (Form 13) for transfer of funds from his previous establishment.</span>
      </div>
      <div class="sig-row" style="margin-top:6px">
        <div class="sig-col"><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span></div>
        <div class="sig-col right">
          <div class="sig-line">Signature of Employer With seal of Establishment</div>
        </div>
      </div>
      ${buildClickwrapNote(clickwrap)}
    </div>`;
  }

  // ==========================================================================
  // FORM 2 — Official EPFO Form 2 (Revised) & Para 44 E-Nomination
  // ==========================================================================
  if (docKey === 'form2') {
    const epfNominees = asc.familyMembers.filter((f) => f.isNominee);
    const nomRows = (epfNominees.length > 0 ? epfNominees : asc.familyMembers).map(
      (f) => `
        <tr>
          <td><strong>${esc(f.name)}</strong></td>
          <td>${esc(asc.residentialAddress || asc.location || '')}</td>
          <td>${esc(f.relationship)}</td>
          <td class="mono">${esc(fmtDmy(f.dob))}</td>
          <td class="mono" style="text-align:center">${f.isNominee ? `${f.nomineePercent}%` : ''}</td>
          <td></td>
        </tr>`
    );
    while (nomRows.length < 3) {
      nomRows.push(`<tr><td style="height:20px"></td><td></td><td></td><td></td><td></td><td></td></tr>`);
    }

    const famRows = asc.familyMembers.map(
      (f, idx) => `
        <tr>
          <td style="text-align:center" class="mono">${idx + 1}</td>
          <td><strong>${esc(f.name)}</strong></td>
          <td>${esc(asc.residentialAddress || asc.location || '')}</td>
          <td class="mono">${esc(fmtDmy(f.dob))}</td>
          <td>${esc(f.relationship)}</td>
        </tr>`
    );
    while (famRows.length < 3) {
      famRows.push(`<tr><td style="text-align:center" class="mono">${famRows.length + 1}</td><td style="height:20px"></td><td></td><td></td><td></td></tr>`);
    }

    return `<div class="${pageCls}">
      <div class="gov-top">
        <div class="top-right">
          <span><strong>Emp Code:</strong> <span class="mono">${esc(idRef)}</span></span>
          <span><strong>FORM 2 (REVISED)</strong></span>
          <span><strong>Est. Code:</strong> <span class="mono">${esc(agency.epfEstCode)}</span></span>
        </div>
        <h1>NOMINATION AND DECLARATION FORM</h1>
        <div class="sub">Under Paragraph 44 of EPF Scheme, 2026 / Paragraph 33 &amp; 61(1) of EPF Scheme, 1952 &amp; Paragraph 18 of Employees' Pension Scheme, 1995</div>
      </div>

      <table class="stat">
        <tr><td class="num">1</td><td class="lbl">Name of the Member (in BLOCK letters)</td><td class="val">${esc(asc.fullName.toUpperCase())}</td></tr>
        <tr><td class="num">2</td><td class="lbl">Father's / Husband's Name</td><td class="val">${esc(asc.fatherOrSpouseName || '')}</td></tr>
        <tr><td class="num">3</td><td class="lbl">Date of Birth (DD/MM/YYYY) &nbsp;|&nbsp; Sex</td><td class="val"><span class="mono">${esc(dobDmy)}</span> &nbsp;|&nbsp; ${esc(asc.gender)}</td></tr>
        <tr><td class="num">4</td><td class="lbl">Marital Status</td><td class="val"><span class="chk-inline">${chk(hasSpouse)} Married</span><span class="chk-inline">${chk(false)} Unmarried</span><span class="chk-inline">${chk(false)} Widow/Divorced</span></td></tr>
        <tr><td class="num">5</td><td class="lbl">Account No. / Universal Account Number (UAN)</td><td class="val mono">${esc(asc.uanNumber || '')}</td></tr>
        <tr><td class="num">6</td><td class="lbl">Date of Joining &nbsp;|&nbsp; PAN</td><td class="val mono">${esc(dojDmy)} &nbsp;|&nbsp; ${esc(asc.panNumber || '')}</td></tr>
        <tr><td class="num">7</td><td class="lbl">Permanent / Present Residential Address</td><td class="val">${esc(asc.residentialAddress || `${asc.location}, ${asc.state}`)}</td></tr>
      </table>

      <div class="sec-bar">PART A (EPF) — NOMINATION</div>
      <div class="para">I hereby nominate the person(s) / cancel the nomination made by me previously and nominate the person(s) mentioned below to receive the amount standing to my credit in the Employees' Provident Fund in the event of my death:</div>
      <table class="stat">
        <thead>
          <tr>
            <th style="width:22%">Name of Nominee(s)</th>
            <th style="width:24%">Address</th>
            <th style="width:14%">Relationship</th>
            <th style="width:12%">Date of Birth</th>
            <th style="width:12%">Share (%)</th>
            <th style="width:16%">Guardian (if minor)</th>
          </tr>
        </thead>
        <tbody>${nomRows.join('')}</tbody>
      </table>
      <div class="para">
        1. *Certified that I have no family as defined in Para 2(g) of the EPF Scheme and should I acquire a family hereafter, the above nomination should be deemed as cancelled.<br/>
        2. *Certified that my father/mother is/are dependent upon me. <em>(Note: Complete Aadhaar e-Signed E-Nomination on EPFO Member Portal per EPF Scheme, 2026 Para 44.)</em>
      </div>

      <div class="sec-bar">PART B (EPS) — PARA 18 FAMILY PARTICULARS</div>
      <div class="para">I hereby furnish below particulars of the members of my family who would be eligible to receive Widow / Children Pension in the event of my premature death in service:</div>
      <table class="stat">
        <thead>
          <tr>
            <th style="width:6%">Sl.</th>
            <th style="width:26%">Name of the Family Member</th>
            <th style="width:32%">Address</th>
            <th style="width:16%">Date of Birth</th>
            <th style="width:20%">Relationship with Member</th>
          </tr>
        </thead>
        <tbody>${famRows.join('')}</tbody>
      </table>

      <div class="sig-row" style="margin-top:8px">
        <div class="sig-col"><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span> &nbsp;|&nbsp; <strong>Place:</strong> ${esc(asc.location || asc.state)}</div>
        <div class="sig-col right"><div class="sig-line">Signature / e-Sign of the Subscriber (${esc(asc.fullName)})</div></div>
      </div>

      <div class="sec-bar">CERTIFICATE BY EMPLOYER</div>
      <div class="para">Certified that the above declaration and nomination has been signed / e-signed before me by Shri/Smt./Kum. <strong>${esc(asc.fullName)}</strong> employed in <strong>${esc(agency.legalName)}</strong> (Est. Code: <span class="mono">${esc(agency.epfEstCode)}</span>) after he/she has read the entries / the entries have been read over to him/her by me and got confirmed by him/her.</div>
      <div class="sig-row" style="margin-top:8px">
        <div class="sig-col"><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span><br/><strong>Establishment:</strong> ${esc(agency.legalName)}</div>
        <div class="sig-col right"><div class="sig-line">Signature of Employer / Authorized Officer</div></div>
      </div>
      ${buildClickwrapNote(clickwrap)}
    </div>`;
  }

  // ==========================================================================
  // FORM III — Official Gratuity Nomination Form (CoSS 2020 / Rule 32, 2026)
  // ==========================================================================
  if (docKey === 'formF') {
    const gratNominees = asc.familyMembers.filter((f) => f.isNominee);
    const gRows = (gratNominees.length > 0 ? gratNominees : asc.familyMembers).map(
      (f) => `
        <tr>
          <td><strong>${esc(f.name)}</strong><br/><span style="font-size:8.4px">${esc(asc.residentialAddress || asc.location || '')}</span></td>
          <td>${esc(f.relationship)}</td>
          <td class="mono">${esc(fmtDmy(f.dob))}</td>
          <td class="mono" style="text-align:center">${f.isNominee ? `${f.nomineePercent}%` : ''}</td>
        </tr>`
    );
    while (gRows.length < 3) {
      gRows.push(`<tr><td style="height:22px"></td><td></td><td></td><td></td></tr>`);
    }

    return `<div class="${pageCls}">
      <div class="gov-top">
        <div class="top-right">
          <span><strong>Emp Code:</strong> <span class="mono">${esc(idRef)}</span></span>
          <span><strong>FORM III</strong></span>
          <span><strong>Rule 32 (CoSS Rules, 2026)</strong></span>
        </div>
        <h1>NOMINATION / FRESH NOMINATION / MODIFICATION OF NOMINATION</h1>
        <div class="sub">[See Rule 32 of the Social Security (Central) Rules, 2026 &amp; Section 55 of the Code on Social Security, 2020 — Replaces Form 'F']</div>
      </div>

      <div class="para"><strong>To:</strong> ${esc(employerFullAddr)}</div>
      <div class="para">
        1. I, Shri/Shrimati/Kumari <strong>${esc(asc.fullName)}</strong> whose particulars are given in the statement below, hereby nominate the person(s) mentioned below to receive the gratuity payable after my death as also the gratuity standing to my credit in the event of my death before that amount has become payable, or having become payable has not been paid and direct that the said amount of gratuity shall be paid in proportion indicated against the name(s) of the nominee(s).<br/>
        2. I hereby certify that the person(s) mentioned is/are a member(s) of my family within the meaning of clause (33) of section 2 of the Code on Social Security, 2020.<br/>
        3. I hereby declare that I have no family within the meaning of clause (33) of section 2 of the said Code. <em>(Strike out if not applicable; fresh Form III must be filed within 90 days of acquiring a family.)</em><br/>
        4. Nomination made herein invalidates my previous nomination. <em>(Fixed-Term Employees are eligible for pro-rata gratuity after 1 year of continuous service.)</em>
      </div>

      <div class="sec-bar">NOMINEE(S)</div>
      <table class="stat">
        <thead>
          <tr>
            <th style="width:44%">Name in full with full address of nominee(s)</th>
            <th style="width:20%">Relationship with the employee</th>
            <th style="width:18%">Date of Birth / Age</th>
            <th style="width:18%">Proportion of Gratuity (%)</th>
          </tr>
        </thead>
        <tbody>${gRows.join('')}</tbody>
      </table>

      <div class="sec-bar">STATEMENT OF EMPLOYEE PARTICULARS</div>
      <table class="stat">
        <tr><td class="num">1</td><td class="lbl">Name of Employee in full</td><td class="val">${esc(asc.fullName)}</td></tr>
        <tr><td class="num">2</td><td class="lbl">Sex &nbsp;|&nbsp; Date of Birth</td><td class="val">${esc(asc.gender)} &nbsp;|&nbsp; <span class="mono">${esc(dobDmy)}</span></td></tr>
        <tr><td class="num">3</td><td class="lbl">Whether Unmarried / Married / Widow / Widower</td><td class="val"><span class="chk-inline">${chk(hasSpouse)} Married</span><span class="chk-inline">${chk(false)} Unmarried</span><span class="chk-inline">${chk(false)} Widow/Widower</span></td></tr>
        <tr><td class="num">4</td><td class="lbl">Department / Branch / Client Deployment</td><td class="val">${esc(clientTitle)} — ${esc(asc.location)} (${esc(asc.state)})</td></tr>
        <tr><td class="num">5</td><td class="lbl">Post held with Associate ID / Employment Type</td><td class="val">${esc(asc.role)} (<span class="mono">${esc(idRef)}</span>) • ${esc(asc.isFixedTerm === false ? 'Permanent' : 'Fixed-Term Employee')}</td></tr>
        <tr><td class="num">6</td><td class="lbl">Date of Appointment (DD/MM/YYYY)</td><td class="val mono">${esc(dojDmy)}${asc.continuityDoj ? ` (Continuity DOJ: ${esc(fmtDmy(asc.continuityDoj))})` : ''}</td></tr>
        <tr><td class="num">7</td><td class="lbl">Permanent Address &nbsp;|&nbsp; PAN</td><td class="val">${esc(asc.residentialAddress || `${asc.location}, ${asc.state}`)} &nbsp;|&nbsp; <span class="mono">${esc(asc.panNumber || '')}</span></td></tr>
      </table>

      <div class="sig-row" style="margin-top:8px">
        <div class="sig-col"><strong>Place:</strong> ${esc(asc.location || asc.state)}<br/><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span></div>
        <div class="sig-col right"><div class="sig-line">Signature / Thumb-impression / e-Sign of Employee (${esc(asc.fullName)})</div></div>
      </div>

      <div class="sec-bar">DECLARATION BY WITNESSES (Required if thumb impression)</div>
      <div class="sig-row" style="margin-top:6px">
        <div class="sig-col"><div class="sig-line">1. Name, Address &amp; Signature of Witness 1</div></div>
        <div class="sig-col right"><div class="sig-line">2. Name, Address &amp; Signature of Witness 2</div></div>
      </div>

      <div class="sec-bar">CERTIFICATE BY THE EMPLOYER (Return attested duplicate within 30 days)</div>
      <div class="para">Certified that the particulars of the above nomination have been verified and recorded in this establishment (<strong>${esc(agency.legalName)}</strong>).</div>
      <div class="sig-row" style="margin-top:6px">
        <div class="sig-col"><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span></div>
        <div class="sig-col right"><div class="sig-line">Signature of Employer / Authorized Officer</div></div>
      </div>
      ${buildClickwrapNote(clickwrap)}
    </div>`;
  }

  // ==========================================================================
  // FORM 1 & FORM 1C — Official ESIC General Regulations, 2026
  // ==========================================================================
  if (docKey === 'esicForm1') {
    const esicNominees = asc.familyMembers.filter((f) => f.isNominee);
    const nom = esicNominees[0] ?? asc.familyMembers[0];
    const famRows = asc.familyMembers.map(
      (f, idx) => `
        <tr>
          <td style="text-align:center" class="mono">${idx + 1}</td>
          <td><strong>${esc(f.name)}</strong></td>
          <td class="mono">${esc(fmtDmy(f.dob))}</td>
          <td>${esc(f.relationship)}</td>
          <td style="text-align:center">${chk(true)} Yes &nbsp; ${chk(false)} No</td>
          <td>${esc(asc.state)}</td>
        </tr>`
    );
    while (famRows.length < 3) {
      famRows.push(`<tr><td style="text-align:center" class="mono">${famRows.length + 1}</td><td style="height:20px"></td><td></td><td></td><td></td><td></td></tr>`);
    }

    return `<div class="${pageCls}">
      <div class="gov-top">
        <div class="top-right">
          <span><strong>Emp Code:</strong> <span class="mono">${esc(idRef)}</span></span>
          <span><strong>FORM 1 &amp; FORM 1C</strong></span>
          <span><strong>Employer ESIC Code:</strong> <span class="mono">${esc(agency.esicCode)}</span></span>
        </div>
        <h1>EMPLOYEES' STATE INSURANCE CORPORATION</h1>
        <h2>DECLARATION FORM (FORM 1 — REG. 11) &amp; NOMINATION FORM (FORM 1C — REG. 78)</h2>
        <div class="sub">Under ESIC (General) Regulations, 2026 &amp; Code on Social Security, 2020 (For Electronic IP Card — Form 1A)</div>
      </div>

      <div class="sec-bar sec-left">(A) INSURED PERSON'S PARTICULARS</div>
      <table class="stat">
        <tr><td class="num">1</td><td class="lbl">ESIC Insurance Number (IP No.)</td><td class="val mono">${esc(asc.esicNumber ?? 'Fresh Registration / N/A (> Wage Ceiling)')}</td></tr>
        <tr><td class="num">2</td><td class="lbl">Name in Full (in BLOCK letters)</td><td class="val">${esc(asc.fullName.toUpperCase())}</td></tr>
        <tr><td class="num">3</td><td class="lbl">Father's / Husband's Name</td><td class="val">${esc(asc.fatherOrSpouseName || '')}</td></tr>
        <tr><td class="num">4</td><td class="lbl">Date of Birth (DD/MM/YYYY) &nbsp;|&nbsp; Sex</td><td class="val"><span class="mono">${esc(dobDmy)}</span> &nbsp;|&nbsp; ${esc(asc.gender)}</td></tr>
        <tr><td class="num">5</td><td class="lbl">Marital Status</td><td class="val"><span class="chk-inline">${chk(hasSpouse)} Married</span><span class="chk-inline">${chk(false)} Unmarried</span><span class="chk-inline">${chk(false)} Widow/Divorced</span></td></tr>
        <tr><td class="num">6</td><td class="lbl">Present &amp; Permanent Address</td><td class="val">${esc(asc.residentialAddress || `${asc.location}, ${asc.state}`)}</td></tr>
        <tr><td class="num">7</td><td class="lbl">Mobile No. &nbsp;|&nbsp; Email ID</td><td class="val"><span class="mono">${esc(asc.mobileNumber || '')}</span> &nbsp;|&nbsp; ${esc(asc.email || '')}</td></tr>
        <tr><td class="num">8</td><td class="lbl">Bank A/C No. &amp; IFSC &nbsp;|&nbsp; PAN</td><td class="val mono">${esc(bankFull)}${asc.ifscCode ? ` / ${esc(asc.ifscCode)}` : ''} &nbsp;|&nbsp; ${esc(asc.panNumber || '')}</td></tr>
        <tr><td class="num">9</td><td class="lbl">Monthly Gross Wages &nbsp;|&nbsp; PwD Status</td><td class="val mono">${esc(inr(gross))} &nbsp;|&nbsp; ${asc.isPwd ? 'Yes (₹25,000 Cap)' : 'No (₹21,000 Cap)'}</td></tr>
      </table>

      <div class="sec-bar sec-left">(B) EMPLOYER'S PARTICULARS</div>
      <table class="stat">
        <tr><td class="num">10</td><td class="lbl">Employer's Code No. &amp; Date of Appointment</td><td class="val mono">${esc(agency.esicCode)} &nbsp;|&nbsp; DOJ: ${esc(dojDmy)}</td></tr>
        <tr><td class="num">11</td><td class="lbl">Name &amp; Address of Employer</td><td class="val">${esc(employerFullAddr)}</td></tr>
        <tr><td class="num">12</td><td class="lbl">Deployment Site &amp; Contribution Period Lock</td><td class="val">${esc(clientTitle)} — ${esc(asc.location)}, ${esc(asc.state)} &nbsp;|&nbsp; ${esc(getEsicLockLabel(asc.esicLockedUntil))}</td></tr>
      </table>

      <div class="sec-bar sec-left">(C) FORM 1C — MANDATORY NOMINATION (REGULATION 78 / SECTION 71)</div>
      <table class="stat">
        <thead>
          <tr>
            <th style="width:32%">Name of Nominee</th>
            <th style="width:20%">Relationship</th>
            <th style="width:36%">Address of Nominee</th>
            <th style="width:12%">Share (%)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${esc(nom?.name || '')}</strong></td>
            <td>${esc(nom?.relationship || '')}</td>
            <td>${esc(nom ? (asc.residentialAddress || asc.location || '') : '')}</td>
            <td class="mono" style="text-align:center">${nom ? `${nom.nomineePercent || 100}%` : ''}</td>
          </tr>
        </tbody>
      </table>

      <div class="sec-bar sec-left">(D) FAMILY PARTICULARS OF INSURED PERSON (FOR MEDICAL CARE)</div>
      <table class="stat">
        <thead>
          <tr>
            <th style="width:5%">Sl.</th>
            <th style="width:26%">Name of Family Member</th>
            <th style="width:15%">Date of Birth</th>
            <th style="width:18%">Relationship</th>
            <th style="width:20%">Residing with IP?</th>
            <th style="width:16%">State / Town</th>
          </tr>
        </thead>
        <tbody>${famRows.join('')}</tbody>
      </table>

      <div class="para">I hereby declare that the particulars given by me are correct to the best of my knowledge and belief. I undertake to intimate the Corporation any changes in the membership of my family within 15 days (Form 1B) and update Form 1C within 90 days of acquiring a family.</div>
      <div class="sig-row" style="margin-top:8px">
        <div class="sig-col"><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span><div class="sig-line">Counter-Signature of Employer</div></div>
        <div class="sig-col right"><div class="sig-line">Signature / Thumb Impression / e-Sign of Insured Person (${esc(asc.fullName)})</div></div>
      </div>
      ${buildClickwrapNote(clickwrap)}
    </div>`;
  }

  // ==========================================================================
  // PRIVACY NOTICE, NDA & BGV — DPDP Act 2023 Sec 7(i) & Sec 6, NDA, BGV, POSH
  // ==========================================================================
  return `<div class="${pageCls}">
    <div class="gov-top">
      <div class="top-right">
        <span><strong>Emp Code:</strong> <span class="mono">${esc(idRef)}</span></span>
        <span><strong>DPDP Act 2023 &amp; IT Act 2000</strong></span>
        <span><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span></span>
      </div>
      <h1>EMPLOYEE PRIVACY NOTICE, NDA, BGV AUTHORIZATION &amp; POSH DECLARATION</h1>
      <div class="sub">Aligned with Digital Personal Data Protection Act, 2023 (Section 7(i) &amp; Section 6), DPDP Rules, 2025 (Rule 3) &amp; POSH Act, 2013</div>
    </div>

    <div class="sec-bar sec-left">1. EMPLOYEE &amp; DEPLOYMENT PARTICULARS</div>
    <table class="stat">
      <tr><td class="num">1</td><td class="lbl">Full Name &nbsp;|&nbsp; Associate ID</td><td class="val">${esc(asc.fullName)} &nbsp;|&nbsp; <span class="mono">${esc(idRef)}</span></td></tr>
      <tr><td class="num">2</td><td class="lbl">Father's / Spouse Name &nbsp;|&nbsp; Date of Birth</td><td class="val">${esc(asc.fatherOrSpouseName || '')} &nbsp;|&nbsp; <span class="mono">${esc(dobDmy)}</span></td></tr>
      <tr><td class="num">3</td><td class="lbl">Mobile No. &nbsp;|&nbsp; Email ID</td><td class="val"><span class="mono">${esc(asc.mobileNumber || '')}</span> &nbsp;|&nbsp; ${esc(asc.email || '')}</td></tr>
      <tr><td class="num">4</td><td class="lbl">PAN &nbsp;|&nbsp; Masked Aadhaar</td><td class="val mono">${esc(asc.panNumber || '')} &nbsp;|&nbsp; ${esc(asc.aadhaarMasked || '')}</td></tr>
      <tr><td class="num">5</td><td class="lbl">Designation &nbsp;|&nbsp; Date of Joining</td><td class="val">${esc(asc.role)} (${esc(asc.category)}) &nbsp;|&nbsp; <span class="mono">${esc(dojDmy)}</span></td></tr>
      <tr><td class="num">6</td><td class="lbl">Employer (Data Fiduciary)</td><td class="val">${esc(agency.legalName)}</td></tr>
      <tr><td class="num">7</td><td class="lbl">Client Deployment &amp; Work Site</td><td class="val">${esc(clientTitle)} — ${esc(asc.location)} (${esc(asc.state)})</td></tr>
      <tr><td class="num">8</td><td class="lbl">Residential Address</td><td class="val">${esc(asc.residentialAddress || '')}</td></tr>
    </table>

    <div class="sec-bar sec-left">2. MANDATORY EMPLOYEE PRIVACY NOTICE (DPDP ACT, 2023 — SECTION 7(i))</div>
    <div class="para">
      Under <strong>Section 7(i)</strong> of the Digital Personal Data Protection Act, 2023 ("Certain Legitimate Uses — Employment Purposes"), <strong>${esc(agency.legalName)}</strong> processes your personal data (identity, KYC, bank/IFSC, attendance, payroll, EPF, ESIC, PT, LWF, Income Tax TDS, group insurance, background verification, and client deputation records) strictly for employment administration, statutory filings, and safeguarding employer/client systems. You may exercise your statutory rights of access, correction, erasure (subject to statutory retention), and grievance redressal by writing to <strong>${esc(agency.hrEmail)}</strong>.
    </div>

    <div class="sec-bar sec-left">3. SEPARATE VOLUNTARY OPT-IN CONSENT (DPDP ACT, 2023 — SECTION 6)</div>
    <div class="para">
      Optional non-essential processing (internal employee newsletters, workplace event photography, and optional partner wellness offers). <em>Declining or withdrawing this consent does not affect your employment, salary, or statutory benefits.</em><br/>
      <span class="chk-inline">${chk(false)} Yes, I voluntarily consent</span>
      <span class="chk-inline">${chk(false)} No, I do not consent</span>
    </div>

    <div class="sec-bar sec-left">4. NON-DISCLOSURE (NDA), BGV AUTHORIZATION &amp; POSH ACKNOWLEDGEMENT</div>
    <div class="para">
      <ol>
        <li><strong>Confidentiality &amp; IP (IT Act Sec 43A / 72A):</strong> I undertake to maintain strict confidentiality of all proprietary data, credentials, customer records, and intellectual property of <strong>${esc(clientTitle)}</strong> and <strong>${esc(agency.legalName)}</strong> during and after my employment.</li>
        <li><strong>Background Verification (BGV) Authorization:</strong> I authorize <strong>${esc(agency.legalName)}</strong> and its empaneled verification agencies to verify my identity, educational qualifications, prior employment, residential address, and court/criminal records.</li>
        <li><strong>POSH &amp; Code of Conduct:</strong> I acknowledge receipt of and agree to abide by the Zero-Tolerance Policy under the Prevention of Sexual Harassment (POSH) Act, 2013 and Workplace Code of Conduct.</li>
      </ol>
    </div>

    <div class="sig-row" style="margin-top:14px">
      <div class="sig-col"><strong>Place:</strong> ${esc(asc.location || asc.state)}<br/><strong>Date:</strong> <span class="mono">${esc(todayDmy)}</span></div>
      <div class="sig-col right"><div class="sig-line">Signature / e-Sign of Employee (${esc(asc.fullName)})</div></div>
    </div>
    ${buildClickwrapNote(clickwrap)}
  </div>`;
};

/** Builds a standalone printable A4 HTML document for one official statutory Joining Kit form */
export const buildStructuredJoiningKitFormHtml = (
  params: StructuredJoiningKitParams
): string => {
  const formName = FORM_TITLE_MAP[params.docKey];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(buildJoiningKitFilename({ empCodeOrRef: params.associate.empCode || params.associate.applicationRef || 'DRAFT', fullName: params.associate.fullName }))}</title>
  <style>${OFFICIAL_FORM_STYLES}</style>
</head>
<body>
  <div class="toolbar">
    <div><strong>${esc(formName)}</strong> — ${esc(params.associate.fullName)} (${esc(params.associate.empCode || params.associate.applicationRef || 'DRAFT')})</div>
    <button type="button" onclick="window.print()">Print / Save PDF</button>
  </div>
  ${renderOfficialFormPage(params, true)}
</body>
</html>`;
};

/** Builds a complete 5-page printable A4 Joining Kit bundle (one full statutory form per page) */
export const buildFullJoiningKitBundleHtml = (params: {
  associate: Associate;
  clients: ClientAccount[];
  agency?: AgencyProfile;
  getClickwrap?: (docKey: JoiningKitDocKey) => JoiningKitClickwrapLike | null | undefined;
}): string => {
  const keys: JoiningKitDocKey[] = ['form11', 'form2', 'formF', 'esicForm1', 'ndaBgv'];
  const pages = keys.map((k, idx) =>
    renderOfficialFormPage(
      {
        docKey: k,
        associate: params.associate,
        clients: params.clients,
        agency: params.agency,
        clickwrap: params.getClickwrap?.(k),
      },
      idx === 0
    )
  );
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(buildJoiningKitFilename({ empCodeOrRef: params.associate.empCode || params.associate.applicationRef || 'DRAFT', fullName: params.associate.fullName }))}</title>
  <style>${OFFICIAL_FORM_STYLES}</style>
</head>
<body>
  <div class="toolbar">
    <div><strong>Joining Kit Forms (Form 11, Form 2, Form III, Form 1 &amp; 1C, Privacy Notice/NDA)</strong> — ${esc(params.associate.fullName)}</div>
    <button type="button" onclick="window.print()">Print / Save All 5 Forms (PDF)</button>
  </div>
  ${pages.join('\n')}
</body>
</html>`;
};
