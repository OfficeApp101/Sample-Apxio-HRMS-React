import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  Download,
  MapPin,
  Printer,
  RotateCw,
  ShieldCheck,
} from 'lucide-react';
import type { AgencyProfile, Associate } from '../../types/hrms.types';
import { buildIdCardFilename } from '../../engine/fileNaming';
import { getVaultDocumentObjectUrl } from '../../services/documentVault';
import { buildQrSvgString, escapeHtml, generateQrMatrix } from '../../utils/hygiene';
import { formatPrettyDate } from './DatePicker';
import { Modal } from './Modal';

interface DigitalIdCardModalProps {
  associate: Associate;
  agencyProfile: AgencyProfile;
  dark: boolean;
  onClose: () => void;
}

export const DigitalIdCardModal: React.FC<DigitalIdCardModalProps> = ({
  associate,
  agencyProfile,
  dark,
  onClose,
}) => {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'flip3d' | 'both'>('flip3d');
  const [flipped, setFlipped] = useState<boolean>(false);

  useEffect(() => {
    let activeUrl: string | null = null;
    void getVaultDocumentObjectUrl(associate.id, 'photo').then((url) => {
      activeUrl = url;
      setPhotoUrl(url);
    });
    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [associate.id]);

  const idDisplay = associate.empCode || associate.applicationRef || 'PRE-JOIN';
  const isCoreTeam =
    associate.clientId === 'INTERNAL' ||
    (associate.empCode || '').toUpperCase().startsWith('APX') ||
    (associate.clientName || '').toLowerCase().includes('apxio internal');
  const rawLoc = (associate.location || associate.state || 'HQ')
    .replace(/^Apxio PeopleTech (?:Private Limited|Pvt\.?\s*Ltd\.?)\s*[-—]\s*/i, '')
    .trim();
  const workLocationLabel = isCoreTeam ? 'Work Location' : 'Deputed Client & Site';
  const workLocationValue = isCoreTeam
    ? `Apxio PeopleTech Pvt Ltd - ${rawLoc}`
    : `${associate.clientName} (${rawLoc})`;
  const workLocationAddress = isCoreTeam
    ? `${agencyProfile.address1}, ${agencyProfile.city}, ${agencyProfile.state} ${agencyProfile.pincode}`
    : `${rawLoc}, ${associate.state}`;
  const deptOrScope = associate.department || associate.engagementType || 'Staffing';
  const initials = associate.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  // Real scannable verification payload (no PII/Aadhaar/PAN — verification metadata only)
  const qrPayload = useMemo(
    () =>
      `APXIO-VERIFY|ID:${idDisplay}|NAME:${associate.fullName}|STATUS:${associate.status}|ORG:${agencyProfile.tradeName || 'Apxio'}`,
    [idDisplay, associate.fullName, associate.status, agencyProfile.tradeName]
  );

  const qrMatrix = useMemo(() => generateQrMatrix(qrPayload), [qrPayload]);

  const downloadCardPng = async (): Promise<void> => {
    const canvas = document.createElement('canvas');
    const W = 1360;
    const H = 840;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = dark ? '#0B1120' : '#E2E8F0';
    ctx.fillRect(0, 0, W, H);

    const drawRoundedRect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number,
      fill: string,
      stroke?: string
    ): void => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    };

    // Front Card
    drawRoundedRect(50, 45, 590, 750, 32, '#0F172A', '#334155');
    const grad = ctx.createLinearGradient(50, 45, 640, 225);
    grad.addColorStop(0, '#4F46E5');
    grad.addColorStop(1, '#7C3AED');
    drawRoundedRect(50, 45, 590, 175, 32, '#4F46E5');
    ctx.fillStyle = grad;
    ctx.fillRect(50, 120, 590, 100);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(agencyProfile.tradeName || 'APXIO HRMS', 86, 108);
    ctx.fillStyle = '#E0E7FF';
    ctx.font = '600 17px sans-serif';
    ctx.fillText(agencyProfile.legalName, 86, 138);
    ctx.fillStyle = '#A5F3FC';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(
      isCoreTeam ? 'OFFICIAL CORE TEAM IDENTITY CARD' : 'OFFICIAL ASSOCIATE IDENTITY CARD',
      86,
      172
    );

    ctx.beginPath();
    ctx.arc(345, 290, 68, 0, Math.PI * 2);
    ctx.fillStyle = '#1E293B';
    ctx.fill();

    let drewPhoto = false;
    if (photoUrl) {
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Photo load failed'));
          el.src = photoUrl;
        });
        const r = 68;
        const size = r * 2;
        const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
        const drawW = img.naturalWidth * scale;
        const drawH = img.naturalHeight * scale;
        ctx.save();
        ctx.beginPath();
        ctx.arc(345, 290, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, 345 - drawW / 2, 290 - drawH / 2, drawW, drawH);
        ctx.restore();
        drewPhoto = true;
      } catch {
        drewPhoto = false;
      }
    }

    ctx.beginPath();
    ctx.arc(345, 290, 68, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#6366F1';
    ctx.stroke();

    ctx.textAlign = 'center';
    if (!drewPhoto) {
      ctx.fillStyle = '#E0E7FF';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText(initials || 'AX', 345, 305);
    }

    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(associate.fullName, 345, 405);
    ctx.fillStyle = '#818CF8';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(associate.role || 'Staffing Associate', 345, 438);

    drawRoundedRect(210, 460, 270, 44, 22, '#064E3B', '#10B981');
    ctx.fillStyle = '#6EE7B7';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`ID: ${idDisplay}`, 345, 489);

    ctx.textAlign = 'left';
    const frontRows: [string, string][] = isCoreTeam
      ? [
          ['WORK LOCATION', workLocationValue],
          ['DEPARTMENT', `${deptOrScope} • ${associate.state}`],
          ['DATE OF JOINING', formatPrettyDate(associate.joiningDate) || associate.joiningDate],
        ]
      : [
          ['CLIENT SITE', workLocationValue],
          ['DEPLOYMENT', `${associate.state} • ${associate.engagementType}`],
          ['DATE OF JOINING', formatPrettyDate(associate.joiningDate) || associate.joiningDate],
          ['VALID UNTIL', formatPrettyDate(associate.contractEndDate) || associate.contractEndDate],
        ];
    let fy = 548;
    frontRows.forEach(([lbl, val]) => {
      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(lbl, 92, fy);
      ctx.fillStyle = '#F1F5F9';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(val.slice(0, 42), 92, fy + 24);
      fy += 54;
    });

    // Back Card
    drawRoundedRect(720, 45, 590, 750, 32, '#0F172A', '#334155');
    drawRoundedRect(720, 45, 590, 88, 32, '#1E293B');
    ctx.fillStyle = '#A5B4FC';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('VERIFICATION & EMERGENCY INFORMATION', 756, 98);

    const backRows: [string, string][] = [
      ['WORK LOCATION ADDRESS', workLocationAddress],
      ['WORK EMAIL', associate.email || agencyProfile.hrEmail],
      ['DEPARTMENT / SCOPE', deptOrScope],
      [
        'AUTHORIZED BY',
        `${agencyProfile.signatoryName} (${agencyProfile.signatoryTitle.split('|')[0].trim()})`,
      ],
      ['HR HELPDESK', agencyProfile.hrEmail],
    ];
    let by = 185;
    backRows.forEach(([lbl, val]) => {
      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(lbl, 760, by);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 18px monospace';
      ctx.fillText(val.slice(0, 42), 760, by + 24);
      by += 62;
    });

    // Render Real Scannable ISO/IEC 18004 QR Code on Canvas
    const qrBox = 152;
    const quiet = 2;
    const fullCells = qrMatrix.size + quiet * 2;
    const cellPx = qrBox / fullCells;
    drawRoundedRect(756, 508, qrBox, qrBox, 12, '#FFFFFF');
    ctx.fillStyle = '#0F172A';
    for (let r = 0; r < qrMatrix.size; r += 1) {
      for (let c = 0; c < qrMatrix.size; c += 1) {
        if (qrMatrix.modules[r][c]) {
          ctx.fillRect(
            756 + (c + quiet) * cellPx,
            508 + (r + quiet) * cellPx,
            Math.ceil(cellPx),
            Math.ceil(cellPx)
          );
        }
      }
    }

    ctx.fillStyle = '#CBD5E1';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('Scan to Verify Identity', 928, 548);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '14px sans-serif';
    ctx.fillText('This card remains the property of', 928, 578);
    ctx.fillText(agencyProfile.legalName.slice(0, 36), 928, 601);
    ctx.fillText('Return immediately upon separation.', 928, 624);

    ctx.fillStyle = '#64748B';
    ctx.font = '13px sans-serif';
    ctx.fillText(
      `${agencyProfile.address1}, ${agencyProfile.city} ${agencyProfile.pincode}`.slice(0, 64),
      760,
      748
    );

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = buildIdCardFilename({ empCodeOrRef: idDisplay, fullName: associate.fullName, isCoreTeam, ext: 'png' });
    a.click();
  };

  const printCardPdf = (): void => {
    const win = window.open('', '_blank', 'width=960,height=740');
    if (!win) return;
    const qrSvg = buildQrSvgString(qrPayload, 96);
    const safeName = escapeHtml(associate.fullName);
    const safeRole = escapeHtml(associate.role || 'Staffing Associate');
    const safeId = escapeHtml(idDisplay);
    const safeTrade = escapeHtml(agencyProfile.tradeName || 'Apxio HRMS');
    const safeLegal = escapeHtml(agencyProfile.legalName);
    const safeLocLabel = escapeHtml(workLocationLabel);
    const safeLocVal = escapeHtml(workLocationValue);
    const safeLocAddr = escapeHtml(workLocationAddress);
    const safeDept = escapeHtml(deptOrScope);
    const safeState = escapeHtml(associate.state);
    const safeEng = escapeHtml(associate.engagementType);
    const safeStatus = escapeHtml(associate.status.toUpperCase());
    const safeEmail = escapeHtml(associate.email || agencyProfile.hrEmail);
    const safeSig = escapeHtml(agencyProfile.signatoryName);
    const safeHrEmail = escapeHtml(agencyProfile.hrEmail);
    const safeClient = escapeHtml(associate.clientName);
    const safeHqAddr = escapeHtml(
      `${agencyProfile.address1}, ${agencyProfile.city} ${agencyProfile.pincode}`
    );
    const safeDoj = escapeHtml(formatPrettyDate(associate.joiningDate) || associate.joiningDate);
    const safeValidUntil = escapeHtml(
      formatPrettyDate(associate.contractEndDate) || associate.contractEndDate
    );
    const safeInitials = escapeHtml(initials || 'AX');
    const safePhoto = photoUrl ? escapeHtml(photoUrl) : '';

    const safeIdTitle = escapeHtml(buildIdCardFilename({ empCodeOrRef: idDisplay, fullName: associate.fullName, isCoreTeam }));
    const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>${safeIdTitle}</title>
      <style>
        body{font-family:Inter,system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:28px;margin:0}
        .wrap{display:flex;flex-wrap:wrap;gap:28px;justify-content:center}
        .card{width:336px;height:524px;border-radius:18px;border:1px solid #cbd5e1;background:#0f172a;color:#f8fafc;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 12px 28px rgba(15,23,42,.18)}
        .hdr{background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:18px 20px}
        .body{padding:18px 20px;flex:1}
        .avatar{width:76px;height:76px;border-radius:999px;margin:0 auto 10px;border:3px solid #818cf8;background:#1e293b;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:24px;overflow:hidden}
        .avatar img{width:100%;height:100%;object-fit:cover}
        .pill{display:inline-block;margin:6px auto 12px;padding:4px 14px;border-radius:999px;background:#064e3b;color:#6ee7b7;font-family:monospace;font-weight:800;font-size:13px}
        .row{margin-bottom:8px}.lbl{font-size:9px;letter-spacing:.08em;color:#94a3b8;font-weight:700;text-transform:uppercase}.val{font-size:12px;font-weight:600;margin-top:2px}
        .qr-row{display:flex;align-items:center;gap:12px;margin-top:12px;padding:10px;border-radius:12px;border:1px solid #334155;background:#111c33}
        .qr-box{background:#fff;border-radius:8px;padding:4px;line-height:0;flex-shrink:0}
        .ftr{padding:10px 18px;background:#1e293b;font-size:10px;color:#94a3b8;text-align:center}
        @media print{body{background:#fff;padding:12px}.card{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
        .pbar{position:fixed;top:14px;right:16px;display:flex;gap:8px;z-index:20} .pbtn{background:#4f46e5;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-weight:700;font-size:11px;cursor:pointer} @media print{.pbar{display:none!important}}
      </style></head><body><div class="pbar"><button type="button" class="pbtn" onclick="window.print()">Print / Save PDF</button><button type="button" class="pbtn" style="background:#334155" onclick="window.close()">Close</button></div>
      <div class="wrap">
        <div class="card">
          <div class="hdr">
            <div style="font-weight:900;font-size:18px;letter-spacing:-.02em">${safeTrade}</div>
            <div style="font-size:10px;opacity:.9">${safeLegal}</div>
          </div>
          <div class="body" style="text-align:center">
            <div class="avatar">${safePhoto ? `<img src="${safePhoto}" alt="${safeName}"/>` : safeInitials}</div>
            <div style="font-size:17px;font-weight:800">${safeName}</div>
            <div style="font-size:12px;color:#a5b4fc;font-weight:600">${safeRole}</div>
            <div class="pill">ID: ${safeId}</div>
            <div style="text-align:left;margin-top:8px">
              <div class="row"><div class="lbl">${safeLocLabel}</div><div class="val">${safeLocVal}</div></div>
              <div class="row"><div class="lbl">${isCoreTeam ? 'Department &amp; State' : 'Deployment State'}</div><div class="val">${isCoreTeam ? `${safeDept} (${safeState})` : `${safeState} (${safeEng})`}</div></div>
              <div class="row"><div class="lbl">${isCoreTeam ? 'Date of Joining' : 'DOJ / Valid Until'}</div><div class="val">${isCoreTeam ? safeDoj : `${safeDoj} — ${safeValidUntil}`}</div></div>
            </div>
          </div>
          <div class="ftr">OFFICIAL DIGITAL IDENTITY CARD • ${safeStatus}</div>
        </div>
        <div class="card">
          <div class="hdr" style="background:#1e293b">
            <div style="font-weight:800;font-size:12px;color:#a5b4fc">VERIFICATION &amp; EMERGENCY DETAILS</div>
          </div>
          <div class="body">
            <div class="row"><div class="lbl">Work Location Address</div><div class="val">${safeLocAddr}</div></div>
            <div class="row"><div class="lbl">Work Email</div><div class="val">${safeEmail}</div></div>
            <div class="row"><div class="lbl">Department / Scope</div><div class="val">${safeDept}</div></div>
            <div class="row"><div class="lbl">Authorized Signatory</div><div class="val">${safeSig}</div></div>
            <div class="row"><div class="lbl">HR Verification Desk</div><div class="val">${safeHrEmail}</div></div>
            <div class="qr-row">
              <div class="qr-box">${qrSvg}</div>
              <div style="font-size:10px;color:#cbd5e1;line-height:1.45">
                <strong style="color:#fff;display:block;margin-bottom:2px">Scannable QR Verification</strong>
                Issued by <strong>${safeLegal}</strong>${isCoreTeam ? ' for corporate identification' : ` for authorized deputation at <strong>${safeClient}</strong>`}.
              </div>
            </div>
          </div>
          <div class="ftr">${safeHqAddr}</div>
        </div>
      </div>
      </body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    try { win.opener = null; } catch { /* ignore */ }
  };

  const renderQrGrid = () => {
    const quiet = 2;
    const full = qrMatrix.size + quiet * 2;
    return (
      <svg
        viewBox={`0 0 ${full} ${full}`}
        className="w-24 h-24 rounded-lg bg-white p-1 shrink-0"
        shapeRendering="crispEdges"
        role="img"
        aria-label={`Verification QR code for ${idDisplay}`}
      >
        <rect width={full} height={full} fill="#ffffff" />
        <g fill="#0f172a">
          {qrMatrix.modules.map((row, r) =>
            row.map((on, c) =>
              on ? <rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1} height={1} /> : null
            )
          )}
        </g>
      </svg>
    );
  };

  const frontFace = (
    <div className="apx-dark-card rounded-2xl border border-slate-700/80 bg-[#0F172A] text-slate-100 overflow-hidden shadow-2xl flex flex-col justify-between min-h-[460px] w-full">
      <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-black tracking-tight text-white">
              {agencyProfile.tradeName || 'Apxio HRMS'}
            </div>
            <div className="text-[10px] text-indigo-100/90 truncate">{agencyProfile.legalName}</div>
          </div>
          <BadgeCheck className="w-6 h-6 text-cyan-300 shrink-0" />
        </div>
      </div>

      <div className="p-5 flex-1 flex flex-col items-center text-center">
        <div className="h-20 w-20 rounded-full border-2 border-indigo-400 bg-slate-800 flex items-center justify-center text-2xl font-extrabold text-indigo-200 overflow-hidden shadow-lg">
          {photoUrl ? (
            <img src={photoUrl} alt={associate.fullName} className="h-full w-full object-cover" />
          ) : (
            initials || 'AX'
          )}
        </div>
        <div className="mt-3 text-base font-extrabold text-white">{associate.fullName}</div>
        <div className="text-xs font-semibold text-indigo-300">{associate.role || 'Staffing Associate'}</div>
        <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 px-3 py-0.5 font-mono text-xs font-extrabold text-emerald-300">
          ID: {idDisplay}
        </span>

        <div className="w-full text-left mt-4 space-y-2 text-[11px]">
          <div className="flex items-start gap-2">
            <Building2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
                {workLocationLabel}
              </div>
              <div className="font-semibold text-slate-100 truncate">{workLocationValue}</div>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
                {isCoreTeam ? 'Department & State' : 'Deployment State'}
              </div>
              <div className="font-semibold text-slate-100">
                {isCoreTeam
                  ? `${deptOrScope} • ${associate.state}`
                  : `${associate.state} • ${associate.engagementType}`}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">DOJ</div>
              <div className="font-mono font-semibold text-emerald-300">
                {formatPrettyDate(associate.joiningDate) || associate.joiningDate}
              </div>
            </div>
            {!isCoreTeam && (
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
                  Valid Until
                </div>
                <div className="font-mono font-semibold text-slate-200">
                  {formatPrettyDate(associate.contractEndDate) || associate.contractEndDate}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-slate-900/95 border-t border-slate-800 px-4 py-2 text-center font-mono text-[10px] font-bold text-slate-400">
        OFFICIAL DIGITAL ID • {associate.status.toUpperCase()}
      </div>
    </div>
  );

  const backFace = (
    <div className="apx-dark-card rounded-2xl border border-slate-700/80 bg-[#0F172A] text-slate-100 overflow-hidden shadow-2xl flex flex-col justify-between min-h-[460px] w-full">
      <div className="bg-slate-800/95 px-5 py-3.5 flex items-center justify-between">
        <span className="text-xs font-extrabold tracking-wide text-indigo-300">
          VERIFICATION &amp; EMERGENCY DETAILS
        </span>
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
      </div>

      <div className="p-5 flex-1 space-y-2.5 text-[11px]">
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
            Work Location Address
          </div>
          <div className="font-semibold text-slate-100">{workLocationAddress}</div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">Work Email</div>
          <div className="font-mono text-cyan-300 truncate">{associate.email || agencyProfile.hrEmail}</div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
            Authorized Signatory
          </div>
          <div className="font-semibold text-slate-200">
            {agencyProfile.signatoryName} ({agencyProfile.signatoryTitle.split('|')[0].trim()})
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
            HR Verification Desk
          </div>
          <div className="font-mono text-slate-300">{agencyProfile.hrEmail}</div>
        </div>

        <div className="mt-3 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3 flex items-center gap-3">
          {renderQrGrid()}
          <div className="text-[10px] text-slate-300 leading-relaxed min-w-0">
            <div className="font-bold text-white mb-0.5">Scan to Verify ID</div>
            <div>
              Property of <strong>{agencyProfile.legalName}</strong>. Return upon separation.
            </div>
          </div>
        </div>
      </div>

      <div className="bg-slate-900/95 border-t border-slate-800 px-4 py-2 text-center text-[10px] text-slate-400 truncate">
        {agencyProfile.address1}, {agencyProfile.city} {agencyProfile.pincode}
      </div>
    </div>
  );

  return (
    <Modal
      title={`Digital ID Card — ${associate.fullName}`}
      subtitle={`${agencyProfile.legalName} • ID: ${idDisplay}`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-slate-700/60 p-1 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('flip3d')}
              className={`rounded-lg px-3 py-1 font-bold cursor-pointer ${
                viewMode === 'flip3d' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-indigo-400'
              }`}
            >
              Interactive 3D Flip
            </button>
            <button
              type="button"
              onClick={() => setViewMode('both')}
              className={`rounded-lg px-3 py-1 font-bold cursor-pointer ${
                viewMode === 'both' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-indigo-400'
              }`}
            >
              Front &amp; Back
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'flip3d' && (
              <button
                type="button"
                onClick={() => setFlipped((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 text-xs font-bold text-indigo-300 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" /> {flipped ? 'Show Front' : 'Flip to Back'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void downloadCardPng()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download PNG
            </button>
            <button
              type="button"
              onClick={printCardPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
          </div>
        </div>

        {viewMode === 'flip3d' ? (
          <div className="flex flex-col items-center py-2">
            <div
              className="apx-3d-scene w-full max-w-[350px] cursor-pointer"
              onClick={() => setFlipped((v) => !v)}
              role="button"
              tabIndex={0}
              aria-label="Flip Digital ID Card"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setFlipped((v) => !v);
                }
              }}
            >
              <div className={`apx-3d-card min-h-[460px] ${flipped ? 'is-flipped' : ''}`}>
                <div className="apx-3d-face">{frontFace}</div>
                <div className="apx-3d-face apx-3d-face-back absolute inset-0">{backFace}</div>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3">
              Click card or press Enter to flip between Front Badge and Back Scannable QR.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {frontFace}
            {backFace}
          </div>
        )}
      </div>
    </Modal>
  );
};
