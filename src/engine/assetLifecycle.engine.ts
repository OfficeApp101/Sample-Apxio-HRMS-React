// ============================================================================
// Apxio HRMS — Phase 7 Asset Custody, Depreciation & Bulk Import Engine
//   • Agency-Owned vs. Client-Owned custody tracking
//   • Straight-line depreciated book value (36m IT / 12m non-IT) for fair recovery
//   • Code on Wages Sec. 18(3) 50% monthly wage cap guidance for F&F recoveries
//   • Bulk CSV/TSV asset importer & Audit-ready Custody Certificate generator
// ============================================================================
import type { AgencyProfile } from '../types/hrms.types';
import type { AssetCategory, IssuedAsset } from '../services/ops.store';
import { getTodayIso } from '../config/statutory.config';
import { inr } from './formatters';

export interface AssetDepreciationResult {
  originalValue: number;
  monthsUsed: number;
  usefulLifeMonths: number;
  depreciatedBookValue: number;
  maxMonthlyWageRecoveryHint: number;
}

export const computeDepreciatedRecoveryValue = (
  asset: Pick<IssuedAsset, 'category' | 'assetValue' | 'issueDate'>,
  asOfIso: string = getTodayIso(),
  monthlyWageForCapHint = 0
): AssetDepreciationResult => {
  const originalValue = Math.max(0, Math.round(asset.assetValue || 0));
  const usefulLifeMonths = asset.category === 'Laptop / IT Hardware' ? 36 : 12;
  const startDate = new Date(`${asset.issueDate}T00:00:00`);
  const endDate = new Date(`${asOfIso}T00:00:00`);
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  const monthsUsed =
    Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs
      ? 0
      : Math.max(
          0,
          (endDate.getFullYear() - startDate.getFullYear()) * 12 +
            (endDate.getMonth() - startDate.getMonth()) -
            (endDate.getDate() < startDate.getDate() ? 1 : 0)
        );

  const remainingRatio = Math.max(0.15, 1 - monthsUsed / usefulLifeMonths);
  const depreciatedBookValue = Math.round(originalValue * remainingRatio);
  const maxMonthlyWageRecoveryHint =
    monthlyWageForCapHint > 0 ? Math.floor(monthlyWageForCapHint * 0.5) : 0;

  return {
    originalValue,
    monthsUsed,
    usefulLifeMonths,
    depreciatedBookValue,
    maxMonthlyWageRecoveryHint,
  };
};

export interface ParsedBulkAssetRow {
  rowNumber: number;
  empCode: string;
  ownerType: 'Agency' | 'Client';
  category: AssetCategory;
  itemName: string;
  serialOrTagNo: string;
  issueDate: string;
  assetValue: number;
  error?: string;
}

export const parseBulkAssetsCsv = (csvText: string): ParsedBulkAssetRow[] => {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const startIdx = /emp|serial|item/i.test(lines[0]) ? 1 : 0;
  const out: ParsedBulkAssetRow[] = [];

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = (lines[i].includes('\t') ? lines[i].split('\t') : lines[i].split(',')).map((c) =>
      c.trim().replace(/^"|"$/g, '')
    );
    const empCode = cols[0] ?? '';
    const ownerRaw = (cols[1] ?? 'Agency').toLowerCase();
    const ownerType: 'Agency' | 'Client' = ownerRaw.includes('client') ? 'Client' : 'Agency';
    const category = (cols[2] || 'Laptop / IT Hardware') as AssetCategory;
    const itemName = cols[3] ?? '';
    const serialOrTagNo = (cols[4] ?? '').toUpperCase();
    const issueDate = cols[5] && /^\d{4}-\d{2}-\d{2}$/.test(cols[5]) ? cols[5] : getTodayIso();
    const assetValue = Number(cols[6] ?? 0);

    let error: string | undefined;
    if (!empCode) error = 'Missing EmpCode';
    else if (!itemName) error = 'Missing ItemName';
    else if (!serialOrTagNo) error = 'Missing SerialOrTagNo';
    else if (!Number.isFinite(assetValue) || assetValue < 0) error = 'Invalid AssetValue';

    out.push({
      rowNumber: i + 1,
      empCode,
      ownerType,
      category,
      itemName,
      serialOrTagNo,
      issueDate,
      assetValue: Number.isFinite(assetValue) ? Math.max(0, Math.round(assetValue)) : 0,
      error,
    });
  }
  return out;
};

export const buildAssetCustodyCertificateText = (
  asset: IssuedAsset,
  agency: AgencyProfile
): string => {
  const dep = computeDepreciatedRecoveryValue(asset);
  return [
    `====================================================================`,
    `${agency.legalName.toUpperCase()} — ASSET HANDOVER & CUSTODY CERTIFICATE`,
    `====================================================================`,
    `Certificate Date : ${getTodayIso()}`,
    `Custodian        : ${asset.associateName} (${asset.empCode})`,
    `Deployment       : ${asset.clientName}`,
    `Asset Owner      : ${asset.ownerType ?? 'Agency'} Property`,
    `Category & Item  : ${asset.category} — ${asset.itemName}`,
    `Serial / Tag No. : ${asset.serialOrTagNo}`,
    `Issue Date       : ${asset.issueDate} | Condition: ${asset.conditionOnIssue ?? 'Good'}`,
    `Original Value   : ${inr(asset.assetValue)} | Depreciated Book Value: ${inr(dep.depreciatedBookValue)}`,
    `Current Status   : ${asset.status}${asset.returnDate ? ` (Returned ${asset.returnDate})` : ''}`,
    `Digital Ack      : ${asset.handoverSignedAt ? `Signed by ${asset.handoverSignedBy || asset.associateName} on ${asset.handoverSignedAt}` : 'Pending ESS Handover Acknowledgement'}`,
    `--------------------------------------------------------------------`,
    `Note: Any loss/damage recovery at exit is computed on depreciated book`,
    `value and strictly adheres to Code on Wages Sec. 18(3) 50% deduction cap.`,
    `====================================================================`,
  ].join('\r\n');
};
