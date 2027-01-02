// ============================================================================
// Apxio HRMS — GST RCMDOM / RCMIMP e-Invoice (Schema v1.2, Eff. 1 Jan 2027)
// & GST IMS (Invoice Management System) Reconciliation Engine
// ============================================================================
import type { AgencyProfile, ClientInvoice, CreditDebitNote } from '../types/hrms.types';
import { STATE_GST_CODES } from '../config/statutory.config';

export type RcmDocumentType = 'RCMDOM' | 'RCMIMP';

export interface RcmSelfInvoiceInput {
  docType: RcmDocumentType;
  selfInvoiceNo: string;
  docDateIso: string; // YYYY-MM-DD
  supplierName: string;
  supplierStateCode?: string; // '96' for Foreign Country in RCMIMP
  sacCode: string;
  description: string;
  taxableValue: number;
  gstRate: number;
  agency: AgencyProfile;
}

export interface GstnRcmEInvoicePayload {
  Version: '1.2';
  TranDtls: {
    TaxSch: 'GST';
    SupTyp: 'B2B';
    RegRev: 'Y';
  };
  DocDtls: {
    Typ: RcmDocumentType;
    No: string;
    Dt: string; // DD/MM/YYYY
  };
  SellerDtls: {
    Gstin: 'URP';
    LglNm: string;
    Pos: string;
    Stcd: string;
  };
  BuyerDtls: {
    Gstin: string;
    LglNm: string;
    Pos: string;
    Stcd: string;
  };
  ItemList: Array<{
    SlNo: '1';
    PrdDesc: string;
    IsServc: 'Y';
    HsnCd: string;
    TotAmt: number;
    AssAmt: number;
    GstRt: number;
    CgstAmt: number;
    SgstAmt: number;
    IgstAmt: number;
    TotItemVal: number;
  }>;
  ValDtls: {
    AssVal: number;
    CgstVal: number;
    SgstVal: number;
    IgstVal: number;
    TotInvVal: number;
  };
}

const toGstnDmy = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

/**
 * Builds a GSTN e-Invoice Schema v1.2 JSON payload for mandatory RCMDOM
 * (Unregistered Domestic Vendor/Advisor) or RCMIMP (Import of Services)
 * effective 1 January 2027 (Notif. 04 & 05/2026-CT).
 */
export const buildRcmEInvoicePayload = (input: RcmSelfInvoiceInput): GstnRcmEInvoicePayload => {
  const buyerStcd = input.agency.stateCode || STATE_GST_CODES[input.agency.state] || '27';
  const sellerStcd = input.docType === 'RCMIMP' ? '96' : (input.supplierStateCode || buyerStcd);
  const isInterState = input.docType === 'RCMIMP' || sellerStcd !== buyerStcd;
  const taxable = Math.round(input.taxableValue * 100) / 100;
  const totalTax = Math.round(taxable * (input.gstRate / 100) * 100) / 100;
  const igst = isInterState ? totalTax : 0;
  const cgst = isInterState ? 0 : Math.round((totalTax / 2) * 100) / 100;
  const sgst = isInterState ? 0 : Math.round((totalTax - cgst) * 100) / 100;
  const totalVal = Math.round((taxable + igst + cgst + sgst) * 100) / 100;

  return {
    Version: '1.2',
    TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'Y' },
    DocDtls: { Typ: input.docType, No: input.selfInvoiceNo, Dt: toGstnDmy(input.docDateIso) },
    SellerDtls: {
      Gstin: 'URP',
      LglNm: input.supplierName.trim(),
      Pos: buyerStcd,
      Stcd: sellerStcd,
    },
    BuyerDtls: {
      Gstin: input.agency.gstin,
      LglNm: input.agency.legalName,
      Pos: buyerStcd,
      Stcd: buyerStcd,
    },
    ItemList: [
      {
        SlNo: '1',
        PrdDesc: input.description,
        IsServc: 'Y',
        HsnCd: input.sacCode,
        TotAmt: taxable,
        AssAmt: taxable,
        GstRt: input.gstRate,
        CgstAmt: cgst,
        SgstAmt: sgst,
        IgstAmt: igst,
        TotItemVal: totalVal,
      },
    ],
    ValDtls: {
      AssVal: taxable,
      CgstVal: cgst,
      SgstVal: sgst,
      IgstVal: igst,
      TotInvVal: totalVal,
    },
  };
};

export interface ImsReconciliationSummary {
  totalInvoices: number;
  acceptedCount: number;
  pendingActionCount: number;
  rejectedCount: number;
  pendingCreditNotesCount: number;
  creditNoteItcAtRiskInr: number;
}

/** Summarizes GST IMS acceptance status & flags Credit Notes at risk of GSTR-2B ITC reversal */
export const evaluateImsComplianceSummary = (
  invoices: ClientInvoice[],
  notes: CreditDebitNote[]
): ImsReconciliationSummary => {
  let acceptedCount = 0;
  let pendingActionCount = 0;
  let rejectedCount = 0;

  invoices.forEach((inv) => {
    const st = inv.imsStatus ?? 'Pending Action';
    if (st === 'Accepted' || st === 'Deemed Accepted') acceptedCount += 1;
    else if (st === 'Rejected') rejectedCount += 1;
    else pendingActionCount += 1;
  });

  const pendingCns = notes.filter(
    (n) => n.type === 'CN' && (n.imsStatus ?? 'Pending Action') !== 'Accepted'
  );
  const creditNoteItcAtRiskInr = pendingCns.reduce((sum, n) => sum + n.gstAmount, 0);

  return {
    totalInvoices: invoices.length,
    acceptedCount,
    pendingActionCount,
    rejectedCount,
    pendingCreditNotesCount: pendingCns.length,
    creditNoteItcAtRiskInr: Math.round(creditNoteItcAtRiskInr * 100) / 100,
  };
};
