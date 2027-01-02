import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Plus,
  Receipt,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { Associate, ClientInvoice, IndianState } from '../../types/hrms.types';
import { STATES, getTodayIso } from '../../config/statutory.config';
import { canApproveEntity, canDeleteRecord, isSuperAdmin } from '../../config/rbac.config';
import { mintId } from '../../engine/idGenerator';
import {
  buildConsultancyAgreementText,
  buildConsultantPayoutCsv,
  computeConsultantPayout,
} from '../../engine/internalAndConsultant.engine';
import { downloadFile, inr, normalizeMobile } from '../../engine/formatters';
import { resolveClientBillingMeta } from '../../engine/billing.engine';
import { useBillingActions } from '../billing/useBillingActions';
import { ADVISOR_BULK_SCHEMA, parseBoolCell, parseDateCell, parseNumCell } from '../../engine/flexibleCsv.engine';
import { downloadExcelWorkbook } from '../../engine/excelWorkbook.engine';
import { useConsultants, type AdvisorInvoiceRecord, type AdvisorReimbursementCategory, type AdvisorReimbursementRecord } from '../../services/consultants.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { useMasterRules } from '../../services/masterRules.store';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import { StatusPill } from '../../components/ui/StatusPill';
import { SuperAdminDeleteButton } from '../../components/shared/SuperAdminDeleteButton';
import { DocumentVaultPanel } from '../../components/shared/DocumentVaultPanel';
import { SlideOverDrawer } from '../../components/shared/SlideOverDrawer';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { AdvancedDataToolbar, AdvancedPaginationBar } from '../../components/shared/AdvancedDataToolbar';
import { useAdvancedListFilter } from '../../hooks/useAdvancedListFilter';
const getQuarterLabelForCycle = (cycle: string): string => {
  const parts = cycle.trim().split(/\s+/);
  const mon = (parts[0] || '').slice(0, 3).toLowerCase();
  const yr = Number(parts[1]) || new Date().getFullYear();
  if (mon === 'apr' || mon === 'may' || mon === 'jun') return `Q1 FY ${yr}-${String((yr + 1) % 100).padStart(2, '0')}`;
  if (mon === 'jul' || mon === 'aug' || mon === 'sep') return `Q2 FY ${yr}-${String((yr + 1) % 100).padStart(2, '0')}`;
  if (mon === 'oct' || mon === 'nov' || mon === 'dec') return `Q3 FY ${yr}-${String((yr + 1) % 100).padStart(2, '0')}`;
  return `Q4 FY ${yr - 1}-${String(yr % 100).padStart(2, '0')}`;
};
type AdvisorTab = 'roster' | 'reimbursements' | 'payouts' | 'form16a';
const makeBlankAdvisor = (
  state: IndianState = 'Maharashtra',
  nextCode = 'ADV101'
): Associate => ({
  id: mintId('cns'),
  empCode: nextCode,
  fullName: '',
  gender: 'Male',
  role: 'Senior Advisor',
  department: 'Advisory',
  category: 'White Collar' as Associate['category'],
  skillLevel: 'Highly Skilled',
  engagementType: 'Sourcing',
  employmentClass: 'Consultant',
  tds194jRate: 10,
  monthlyRetainerFee: 60_000,
  consultantGstRegistered: false,
  consultantGstin: '',
  epsEligible: false,
  clientId: 'INTERNAL',
  clientName: 'Apxio Advisory',
  location: state,
  poNumber: '',
  state,
  status: 'Active',
  joiningDate: getTodayIso(),
  contractEndDate: '2027-12-31',
  monthlyGross: 60_000,
  monthlyBillRate: 0,
  salaryStructure: { basic: 60_000, hra: 0, specialAllowance: 0, customComponents: [] },
  familyMembers: [],
  panNumber: '',
  aadhaarMasked: '',
  uanNumber: '',
  esicNumber: null,
  esicLockedUntil: null,
  bankAccountLast4: '',
  bankAccountNumber: '',
  ifscCode: '',
  pfOnActuals: false,
  lwfApplicable: false,
  lwwApplicable: false,
  insuranceMonthlyCost: 0,
  insuranceTags: [],
  docs: { aadhaar: false, panCard: false, cancelledCheque: false, educationCert: false, bgvCleared: false },
  joiningKitCollected: { form2: false, form11: false, formF: false, esicForm1: false, ndaBgv: true },
  salaryHold: false,
  salaryHoldReason: '',
  arrearsAmount: 0,
  arrearsReason: '',
  payableDays: 31,
  totalDays: 31,
  overtimeHours: 0,
  timesheetStatus: 'Approved',
  clientManager: 'Management',
});
export const AdvisorsView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeCycle, agencyProfile, clients, idSequences, mintAdvisorId, mintInvoiceNo, logAudit, activeUser, toast } = useWorkspace();
  const { advisors, invoices, reimbursements, updateBundle } = useConsultants();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const { rules: masterRules } = useMasterRules();
  const masterAdvisorRoles = useMemo(() => {
    const v = masterRules.customVariables.find(
      (x) => x.key.toUpperCase() === 'ADVISOR_ROLES' && typeof x.value === 'string' && x.value.trim()
    );
    return v ? String(v.value).split(',').map((s) => s.trim()).filter(Boolean) : [];
  }, [masterRules.customVariables]);
  const [tab, setTab] = useState<AdvisorTab>('roster');
  const [modalOpen, setModalOpen] = useState(false);
  const [quickInviteOpen, setQuickInviteOpen] = useState(false);
  const [vaultAdvisorId, setVaultAdvisorId] = useState<string | null>(null);
  const [quickInviteForm, setQuickInviteForm] = useState<{
    fullName: string;
    contact: string;
    retainerFee: number;
    tdsRate: 2 | 10;
    clientId: string;
    contractEndDate: string;
    engagementModel: 'Fixed Monthly Retainer' | 'Milestone / Deliverable-Based' | 'Per-Day / Hourly';
    sowSummary: string;
    rcmMode: 'NONE' | 'RCMDOM' | 'RCMIMP';
    ldcCertNo: string;
    ldcRate: number;
    ldcValidTo: string;
  }>({
    fullName: '',
    contact: '',
    retainerFee: 60_000,
    tdsRate: 10,
    clientId: 'INTERNAL',
    contractEndDate: '2027-12-31',
    engagementModel: 'Fixed Monthly Retainer',
    sowSummary: '',
    rcmMode: 'NONE',
    ldcCertNo: '',
    ldcRate: 0,
    ldcValidTo: '',
  });
  const [bulkAdvOpen, setBulkAdvOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Associate>(() => makeBlankAdvisor());
  const [selAdvisorIds, setSelAdvisorIds] = useState<string[]>([]);
  const [selInvIds, setSelInvIds] = useState<string[]>([]);
  const [selReimbIds, setSelReimbIds] = useState<string[]>([]);
  const [reimbModalOpen, setReimbModalOpen] = useState(false);
  const [reimbForm, setReimbForm] = useState<{
    advisorId: string;
    category: AdvisorReimbursementCategory;
    expenseDate: string;
    amount: number;
    description: string;
  }>({
    advisorId: '',
    category: 'Travel & Conveyance',
    expenseDate: getTodayIso(),
    amount: 0,
    description: '',
  });
  const isSuperAdminUser = isSuperAdmin(activeUser);
  const { issueClientInvoice } = useBillingActions();
  const [billModalAdvisor, setBillModalAdvisor] = useState<Associate | null>(null);
  const [billPoNumber, setBillPoNumber] = useState<string>('');
  const [billSourceInvId, setBillSourceInvId] = useState<string | null>(null);
  const canApproveAdvisor = canApproveEntity(activeUser, 'advisor');
  const advisorFilterConfig = useMemo(
    () => ({
      getSearchText: (a: Associate) =>
        `${a.fullName} ${a.empCode} ${a.role} ${a.panNumber} ${a.state} ${a.clientName} ${a.email || ''} ${a.mobileNumber || ''}`,
      tokenFields: {
        state: (a: Associate) => a.state,
        client: (a: Associate) => a.clientName,
        pan: (a: Associate) => a.panNumber,
        fee: (a: Associate) => a.monthlyRetainerFee ?? a.monthlyGross,
      },
      facets: [
        {
          key: 'state',
          label: 'States',
          options: STATES.map((st) => ({ value: st, label: st })),
          accessor: (a: Associate) => a.state,
        },
        {
          key: 'gst',
          label: 'GST Status',
          options: [
            { value: 'yes', label: 'GST Registered (+18%)' },
            { value: 'no', label: 'Unregistered (0%)' },
          ],
          accessor: (a: Associate) => (a.consultantGstRegistered ? 'yes' : 'no'),
        },
        {
          key: 'client',
          label: 'Mapped Client',
          options: [
            { value: 'INTERNAL', label: 'Apxio Advisory (Internal)' },
            ...clients.map((c) => ({ value: c.id, label: c.name })),
          ],
          accessor: (a: Associate) => a.clientId || 'INTERNAL',
        },
      ],
      numericRange: {
        label: 'Monthly Retainer (₹)',
        accessor: (a: Associate) => a.monthlyRetainerFee ?? a.monthlyGross,
      },
      cohorts: [
        {
          id: 'CLIENT_MAPPED',
          label: 'Client-Mapped',
          predicate: (a: Associate) => Boolean(a.clientId && a.clientId !== 'INTERNAL'),
        },
        {
          id: 'GST_REG',
          label: 'GST Registered',
          predicate: (a: Associate) => Boolean(a.consultantGstRegistered),
        },
      ],
      defaultPageSize: 25,
    }),
    [clients]
  );
  const advisorList = useAdvancedListFilter(advisors, advisorFilterConfig);
  const payoutPreviews = useMemo(
    () =>
      advisors
        .filter((a) => a.status !== 'Exited')
        .map((a) => {
          const mappedClient = clients.find((c) => c.id === a.clientId);
          return computeConsultantPayout(a, activeCycle, undefined, { client: mappedClient });
        }),
    [advisors, activeCycle, clients]
  );
  const totalRetainer = payoutPreviews.reduce((s, p) => s + p.retainerFee, 0);
  const totalTds = payoutPreviews.reduce((s, p) => s + p.tds194jAmount, 0);
  const totalNet = payoutPreviews.reduce((s, p) => s + p.netPayable, 0);
  const pendingInvCount = invoices.filter((i) => i.status === 'Submitted' || i.status === 'Approved').length;
  const openCreate = () => {
    const existingMax = advisors.reduce((acc, a) => {
      const m = /^ADV(\d+)$/i.exec(String(a.empCode || '').trim());
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 100);
    const previewCode = `ADV${Math.max(idSequences.lastAdvisorSeq ?? 100, existingMax) + 1}`;
    setEditingId(null);
    setDraft(makeBlankAdvisor(agencyProfile.state, previewCode));
    setModalOpen(true);
  };
  const openEdit = (advisor: Associate) => {
    setEditingId(advisor.id);
    setDraft({ ...advisor });
    setModalOpen(true);
  };
  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.fullName.trim()) {
      toast('Name Required', 'Enter the advisor full name.', 'warning');
      return;
    }
    const fee = Math.max(0, Math.round(draft.monthlyRetainerFee ?? draft.monthlyGross ?? 0));
    const finalCode = editingId
      ? draft.empCode.trim()
      : mintAdvisorId(advisors.map((a) => a.empCode));
    const clean: Associate = {
      ...draft,
      empCode: finalCode,
      fullName: draft.fullName.trim(),
      department: (draft.department || 'Advisory').trim(),
      employmentClass: 'Consultant',
      monthlyRetainerFee: fee,
      monthlyGross: fee,
      monthlyBillRate: 0,
      lwfApplicable: false,
      lwwApplicable: false,
      epsEligible: false,
      bankAccountLast4: (draft.bankAccountNumber || '').slice(-4),
      salaryStructure: { basic: fee, hra: 0, specialAllowance: 0, customComponents: [] },
    };
    updateBundle((prev) => ({
      ...prev,
      advisors: editingId
        ? prev.advisors.map((x) => (x.id === editingId ? clean : x))
        : [clean, ...prev.advisors],
    }));
    logAudit(activeUser.fullName, `${editingId ? 'Updated' : 'Added'} Advisor ${clean.fullName}`);
    toast(editingId ? 'Advisor Updated' : 'Advisor Added', `${clean.fullName} saved to isolated Advisors store.`);
    setModalOpen(false);
  };
  const handleBulkPushToPayout = (targetAdvisors: Associate[]) => {
    if (!canApproveAdvisor || targetAdvisors.length === 0) return;
    const existingIds = new Set(
      invoices
        .filter((inv) => inv.cycle === activeCycle && inv.status !== 'Rejected')
        .map((inv) => inv.advisorId)
    );
    const eligible = targetAdvisors.filter((a) => !existingIds.has(a.id));
    const skipped = targetAdvisors.length - eligible.length;
    if (eligible.length === 0) {
      toast(
        'Already Queued',
        `All selected advisor(s) already have an invoice in Monthly Payouts for ${activeCycle}.`,
        'warning'
      );
      setSelAdvisorIds([]);
      return;
    }
    const newInvs: AdvisorInvoiceRecord[] = eligible.map((advisor) => {
      const mappedClient = clients.find((c) => c.id === advisor.clientId);
      const p = computeConsultantPayout(advisor, activeCycle, undefined, { client: mappedClient });
      return {
        id: mintId('adv-inv'),
        advisorId: advisor.id,
        advisorName: advisor.fullName,
        cycle: activeCycle,
        invoiceNo: `INV-${p.empCode}-${activeCycle.replace(/\s+/g, '').toUpperCase()}`,
        invoiceDate: getTodayIso(),
        deliverableSummary: `Monthly advisory retainer (${activeCycle})`,
        retainerFee: p.retainerFee,
        reimbursementAmount: p.reimbursementAmount,
        gstAmount: p.gstAmount,
        grossInvoiceValue: p.grossInvoiceValue,
        tdsRate: p.tds194jRate,
        tdsAmount: p.tds194jAmount,
        netPayable: p.netPayable,
        clientServiceFee: p.clientServiceFee,
        reimbursementServiceFee: p.reimbursementServiceFee,
        clientBillableTotal: p.clientBillableTotal,
        status: 'Approved',
        form16AQuarter: getQuarterLabelForCycle(activeCycle),
        form16AStatus: 'Pending',
      };
    });
    updateBundle((prev) => ({ ...prev, invoices: [...newInvs, ...prev.invoices] }));
    logAudit(activeUser.fullName, `Bulk pushed ${newInvs.length} advisor invoice(s) to payout (${activeCycle})`);
    toast('Bulk Pushed to Payout', `${newInvs.length} advisor invoice(s) queued for ${activeCycle}${skipped > 0 ? ` (${skipped} already queued, skipped)` : ''}.`);
    setSelAdvisorIds([]);
  };
  const handleBulkBillAdvisorsToClient = (
    items: Array<{ advisor: Associate; sourceInv?: AdvisorInvoiceRecord }>
  ) => {
    if (items.length === 0) return;
    let created = 0;
    let skipped = 0;
    const today = getTodayIso();
    for (const { advisor, sourceInv } of items) {
      const mappedClient = clients.find((c) => c.id === advisor.clientId);
      if (!mappedClient || advisor.clientId === 'INTERNAL') {
        skipped += 1;
        continue;
      }
      const reimb = Math.max(0, Math.round(sourceInv?.reimbursementAmount ?? 0));
      const poNumber = mappedClient.workLocations?.[0]?.pos?.[0]?.poNumber ?? advisor.poNumber ?? '';
      const payout = computeConsultantPayout(advisor, activeCycle, undefined, {
        client: mappedClient,
        reimbursementAmount: 0,
      });
      const meta = resolveClientBillingMeta(
        mappedClient,
        agencyProfile,
        advisor.location,
        poNumber || undefined
      );
      const dueDt = new Date(`${today}T00:00:00`);
      dueDt.setDate(dueDt.getDate() + (mappedClient.paymentTermsDays || 30));
      const dueIso = dueDt.toISOString().slice(0, 10);
      const basePrincipal = payout.retainerFee + payout.reimbursementAmount;
      const totalServiceFee = payout.clientServiceFee + payout.reimbursementServiceFee;
      const taxableValue = basePrincipal + totalServiceFee;
      const isSez = meta.gstType === 'SEZ-LUT (0%)';
      const gstRate = isSez ? 0 : 18;
      const gstAmount = isSez ? 0 : Math.round(taxableValue * 0.18);
      const totalAmount = taxableValue + gstAmount;
      const invNo = mintInvoiceNo('Advisor', activeCycle, meta.billingState);
      const newClientInv: ClientInvoice = {
        id: mintId('inv'),
        invoiceNo: invNo,
        clientId: mappedClient.id,
        clientName: mappedClient.name,
        category: 'Advisor',
        billingMonth: activeCycle,
        issueDate: today,
        dueDate: dueIso,
        sacCode: '998519',
        baseValue: basePrincipal,
        serviceFeeAmount: totalServiceFee,
        taxableValue,
        gstType: meta.gstType,
        gstRate,
        gstAmount,
        totalAmount,
        irnStatus: 'Pending IRN',
        workflowStage: 'Proforma',
        payments: [],
        poNumber: poNumber || undefined,
        locationLabel: advisor.location || undefined,
        sourceIds: sourceInv ? [sourceInv.id, advisor.id] : [advisor.id],
        lineSummary: `Advisor (${advisor.fullName} • ${advisor.empCode}) Retainer ${inr(payout.retainerFee)} + Service Fee ${inr(payout.clientServiceFee)}${
          reimb > 0
            ? ` + Taxable Reimb. ${inr(reimb)}${sourceInv?.reimbursementNote ? ` (${sourceInv.reimbursementNote})` : ''} + Reimb. Fee ${inr(payout.reimbursementServiceFee)}`
            : ''
        }`,
      };
      const ok = issueClientInvoice({ invoice: newClientInv, allowDuplicateOverride: true });
      if (ok !== false) created += 1;
    }
    if (created > 0) {
      logAudit(activeUser.fullName, `Bulk generated ${created} Advisor Client Billing Proforma(s) (${activeCycle})`);
      toast(
        `Bulk Billed (${created})`,
        `${created} Proforma invoice(s) sent to Client Billing (ADV series)${skipped ? ` • ${skipped} internal skipped` : ''}.`
      );
    } else if (skipped > 0) {
      toast('No Client-Mapped Advisors', `Skipped ${skipped} internal advisor(s) without a mapped client.`, 'warning');
    }
  };
  const handleReversePayoutInvoice = (inv: AdvisorInvoiceRecord) => {
    if (!isSuperAdminUser) {
      toast('Super Admin Only', 'Only Super Admin can reverse an advisor invoice once moved to payout.', 'warning');
      return;
    }
    updateBundle((p) => ({
      ...p,
      invoices: p.invoices.map((x) =>
        x.id === inv.id
          ? { ...x, status: 'Submitted', paidOn: undefined, utrRef: undefined }
          : x
      ),
    }));
    logAudit(activeUser.fullName, `Reversed advisor invoice ${inv.invoiceNo} from ${inv.status} back to Submitted`);
    toast('Invoice Reversed', `${inv.invoiceNo} moved back to Submitted for review.`, 'warning');
  };
  const handleAddAdvisorReimbursement = (e: React.FormEvent) => {
    e.preventDefault();
    const adv = advisors.find((a) => a.id === reimbForm.advisorId) ?? advisors[0];
    if (!adv) {
      toast('Select Advisor', 'Choose an advisor for this reimbursement claim.', 'warning');
      return;
    }
    const amt = Math.max(0, Math.round(reimbForm.amount));
    if (amt <= 0) {
      toast('Invalid Amount', 'Enter a reimbursement amount greater than ₹0.', 'warning');
      return;
    }
    const mappedCli = adv.clientId !== 'INTERNAL' ? clients.find((c) => c.id === adv.clientId) : undefined;
    const feePct = mappedCli ? Number(mappedCli.reimbursementServiceFeePercent) || 0 : 0;
    const feeAmt = Math.round((amt * feePct) / 100);
    const subtotal = amt + feeAmt;
    const billTotal = mappedCli ? subtotal + Math.round(subtotal * 0.18) : 0;
    const rec: AdvisorReimbursementRecord = {
      id: mintId('adv-rmb'),
      advisorId: adv.id,
      advisorName: adv.fullName,
      clientId: mappedCli?.id,
      clientName: mappedCli?.name,
      cycle: activeCycle,
      expenseDate: reimbForm.expenseDate || getTodayIso(),
      category: reimbForm.category,
      description: reimbForm.description.trim() || `${reimbForm.category} claim`,
      amount: amt,
      clientReimbFeePercent: feePct,
      clientReimbFeeAmount: feeAmt,
      clientBillableTotal: billTotal,
      status: 'Submitted',
      submittedOn: getTodayIso(),
    };
    updateBundle((prev) => ({
      ...prev,
      reimbursements: [rec, ...(prev.reimbursements ?? [])],
    }));
    logAudit(activeUser.fullName, `Added Advisor Reimbursement ${inr(amt)} for ${adv.fullName}`);
    toast('Reimbursement Added', `${rec.category} claim (${inr(amt)}) added for ${adv.fullName}.`);
    setReimbModalOpen(false);
    setReimbForm({ advisorId: '', category: 'Travel & Conveyance', expenseDate: getTodayIso(), amount: 0, description: '' });
  };
  const handleBillReimbursementsToClient = (claims: AdvisorReimbursementRecord[]) => {
    const eligible = claims.filter((c) => !c.billedInvoiceNo && c.clientId && c.clientId !== 'INTERNAL');
    if (eligible.length === 0) {
      toast('No Billable Claims', 'Select unbilled, client-mapped reimbursement claims.', 'warning');
      return;
    }
    const today = getTodayIso();
    let created = 0;
    const billedMap = new Map<string, string>();
    // Group by clientId so each client gets one clean Reimbursement invoice
    const byClient = new Map<string, AdvisorReimbursementRecord[]>();
    for (const c of eligible) {
      const list = byClient.get(c.clientId!) ?? [];
      list.push(c);
      byClient.set(c.clientId!, list);
    }
    byClient.forEach((group, cid) => {
      const mappedClient = clients.find((c) => c.id === cid);
      if (!mappedClient) return;
      const firstPo = mappedClient.workLocations?.[0]?.pos?.[0]?.poNumber ?? '';
      const meta = resolveClientBillingMeta(mappedClient, agencyProfile, undefined, firstPo || undefined);
      const feePct = Number(mappedClient.reimbursementServiceFeePercent) || 0;
      const principal = group.reduce((s, r) => s + r.amount, 0);
      const serviceFee = Math.round((principal * feePct) / 100);
      const taxable = principal + serviceFee;
      const isSez = meta.gstType === 'SEZ-LUT (0%)';
      const gstAmt = isSez ? 0 : Math.round(taxable * 0.18);
      const total = taxable + gstAmt;
      const dueDt = new Date(`${today}T00:00:00`);
      dueDt.setDate(dueDt.getDate() + (mappedClient.paymentTermsDays || 30));
      const invNo = mintInvoiceNo('Reimbursement', activeCycle, meta.billingState);
      const newInv: ClientInvoice = {
        id: mintId('inv'),
        invoiceNo: invNo,
        clientId: mappedClient.id,
        clientName: mappedClient.name,
        category: 'Reimbursement',
        billingMonth: activeCycle,
        issueDate: today,
        dueDate: dueDt.toISOString().slice(0, 10),
        sacCode: '998519',
        baseValue: principal,
        serviceFeeAmount: serviceFee,
        taxableValue: taxable,
        gstType: meta.gstType,
        gstRate: isSez ? 0 : 18,
        gstAmount: gstAmt,
        totalAmount: total,
        irnStatus: 'Pending IRN',
        workflowStage: 'Proforma',
        payments: [],
        poNumber: firstPo || undefined,
        sourceIds: group.map((g) => g.id),
        lineSummary: `Advisor Reimbursements (${group.length} claim${group.length === 1 ? '' : 's'}): ${inr(principal)} + Reimb. Fee (${feePct}%) ${inr(serviceFee)}`,
      };
      const ok = issueClientInvoice({ invoice: newInv, allowDuplicateOverride: true });
      if (ok !== false) {
        created += 1;
        group.forEach((g) => billedMap.set(g.id, invNo));
      }
    });
    if (billedMap.size > 0) {
      updateBundle((prev) => ({
        ...prev,
        reimbursements: (prev.reimbursements ?? []).map((r) =>
          billedMap.has(r.id) ? { ...r, billedInvoiceNo: billedMap.get(r.id) } : r
        ),
      }));
      logAudit(activeUser.fullName, `Billed ${billedMap.size} Advisor Reimbursement(s) across ${created} Client Invoice(s)`);
      toast('Reimbursements Billed', `Created ${created} Client Billing Reimbursement invoice(s) for ${billedMap.size} claim(s).`);
      setSelReimbIds([]);
    }
  };
  const handleCreateCycleInvoice = (advisor: Associate) => {
    const already = invoices.find(
      (inv) => inv.advisorId === advisor.id && inv.cycle === activeCycle && inv.status !== 'Rejected'
    );
    if (already) {
      toast('Already in Payout', `${already.invoiceNo} is already queued for ${activeCycle} (${already.status}).`, 'warning');
      return;
    }
    const mappedClient = clients.find((c) => c.id === advisor.clientId);
    const p = computeConsultantPayout(advisor, activeCycle, undefined, { client: mappedClient });
    const inv: AdvisorInvoiceRecord = {
      id: mintId('adv-inv'),
      advisorId: advisor.id,
      advisorName: advisor.fullName,
      cycle: activeCycle,
      invoiceNo: `INV-${p.empCode}-${activeCycle.replace(/\s+/g, '').toUpperCase()}`,
      invoiceDate: getTodayIso(),
      deliverableSummary: `Monthly advisory retainer (${activeCycle})`,
      retainerFee: p.retainerFee,
      reimbursementAmount: p.reimbursementAmount,
      gstAmount: p.gstAmount,
      grossInvoiceValue: p.grossInvoiceValue,
      tdsRate: p.tds194jRate,
      tdsAmount: p.tds194jAmount,
      netPayable: p.netPayable,
      clientServiceFee: p.clientServiceFee,
      reimbursementServiceFee: p.reimbursementServiceFee,
      clientBillableTotal: p.clientBillableTotal,
      status: 'Approved',
      form16AQuarter: getQuarterLabelForCycle(activeCycle),
      form16AStatus: 'Pending',
    };
    updateBundle((prev) => ({ ...prev, invoices: [inv, ...prev.invoices] }));
    toast('Monthly Invoice Queued', `${inv.invoiceNo} queued for payout (${inr(inv.netPayable)}).`);
  };
  const openClientBillModal = (advisor: Associate, sourceInv?: AdvisorInvoiceRecord) => {
    const mappedClient = clients.find((c) => c.id === advisor.clientId);
    if (!mappedClient || advisor.clientId === 'INTERNAL') {
      toast('No Client Mapped', 'Map this advisor to a Client Account before generating a client invoice.', 'warning');
      return;
    }
    const firstPo = mappedClient.workLocations?.[0]?.pos?.[0]?.poNumber ?? advisor.poNumber ?? '';
    setBillModalAdvisor(advisor);
    setBillPoNumber(firstPo);
    setBillSourceInvId(sourceInv?.id ?? null);
  };
  const handleGenerateClientInvoice = () => {
    if (!billModalAdvisor) return;
    const mappedClient = clients.find((c) => c.id === billModalAdvisor.clientId);
    if (!mappedClient) return;
    const payout = computeConsultantPayout(billModalAdvisor, activeCycle, undefined, {
      client: mappedClient,
      reimbursementAmount: 0,
    });
    const meta = resolveClientBillingMeta(
      mappedClient,
      agencyProfile,
      billModalAdvisor.location,
      billPoNumber || undefined
    );
    const today = getTodayIso();
    const dueDt = new Date(`${today}T00:00:00`);
    dueDt.setDate(dueDt.getDate() + (mappedClient.paymentTermsDays || 30));
    const dueIso = dueDt.toISOString().slice(0, 10);
    const basePrincipal = payout.retainerFee + payout.reimbursementAmount;
    const totalServiceFee = payout.clientServiceFee + payout.reimbursementServiceFee;
    const taxableValue = basePrincipal + totalServiceFee;
    const isSez = meta.gstType === 'SEZ-LUT (0%)';
    const gstRate = isSez ? 0 : 18;
    const gstAmount = isSez ? 0 : Math.round(taxableValue * 0.18);
    const totalAmount = taxableValue + gstAmount;
    const invNo = mintInvoiceNo('Advisor', activeCycle, meta.billingState);
    const newClientInv: ClientInvoice = {
      id: mintId('inv'),
      invoiceNo: invNo,
      clientId: mappedClient.id,
      clientName: mappedClient.name,
      category: 'Advisor',
      billingMonth: activeCycle,
      issueDate: today,
      dueDate: dueIso,
      sacCode: '998519',
      baseValue: basePrincipal,
      serviceFeeAmount: totalServiceFee,
      taxableValue,
      gstType: meta.gstType,
      gstRate,
      gstAmount,
      totalAmount,
      irnStatus: 'Pending IRN',
      workflowStage: 'Proforma',
      payments: [],
      poNumber: billPoNumber || undefined,
      locationLabel: billModalAdvisor.location || undefined,
      sourceIds: billSourceInvId ? [billSourceInvId, billModalAdvisor.id] : [billModalAdvisor.id],
      lineSummary: `Advisor (${billModalAdvisor.fullName} • ${billModalAdvisor.empCode}) Retainer ${inr(payout.retainerFee)} + Service Fee ${inr(payout.clientServiceFee)}`,
    };
    const ok = issueClientInvoice({ invoice: newClientInv, allowDuplicateOverride: true });
    if (ok !== false) {
      logAudit(
        activeUser.fullName,
        `Generated Client Billing Proforma ${invNo} for Advisor ${billModalAdvisor.fullName} → ${mappedClient.name} (${inr(totalAmount)})`
      );
      setBillModalAdvisor(null);
    }
  };
  const labelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-cyan-400" /> Advisors &amp; Consultants
          </h1>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Independent consultants &amp; 60+ advisors — TDS u/s 194J deducted on base fee excluding GST; quarterly Form 131 (ex-Form 16A) issued (exempt from EPF, ESIC, PT, LWF &amp; attendance punch-in).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickInviteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Quick Invite (&lt;60s)
          </button>
          <button
            type="button"
            onClick={() => setBulkAdvOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
          >
            <Upload className="w-3.5 h-3.5" /> Bulk Import (.XLSX / .CSV)
          </button>
          <button
            type="button"
            onClick={() => {
              downloadExcelWorkbook(`Apxio_Advisors_Roster_${activeCycle.replace(/\s+/g, '_')}.xlsx`, {
                schema: ADVISOR_BULK_SCHEMA,
                mode: 'full',
                isTemplate: false,
                dynamicOptions: { ClientId: ['INTERNAL', ...clients.map((c) => c.id)] },
                rows: advisors.map((a) => ({
                  FullName: a.fullName,
                  Role: a.role,
                  MonthlyRetainerFee: a.monthlyRetainerFee ?? a.monthlyGross,
                  State: a.state,
                  ClientId: a.clientId || 'INTERNAL',
                  Tds194jRate: a.tds194jRate ?? 10,
                  GstRegistered: a.consultantGstRegistered ? 'true' : 'false',
                  ConsultantGstin: a.consultantGstin ?? '',
                  PAN: a.panNumber,
                  Mobile: a.mobileNumber ?? '',
                  Email: a.email ?? '',
                  BankAccountNumber: a.bankAccountNumber ?? '',
                  IFSC: a.ifscCode,
                  ContractEndDate: a.contractEndDate,
                })),
              });
              toast('Advisors Exported (.xlsx)', `Downloaded ${advisors.length} advisor profile(s).`);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr} hover:border-emerald-500 text-emerald-400`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export .XLSX
          </button>
          <button
            type="button"
            onClick={() => {
              if (payoutPreviews.length === 0) {
                toast('No Advisors', 'Add at least one active advisor first.', 'warning');
                return;
              }
              const csv = buildConsultantPayoutCsv(payoutPreviews, activeCycle);
              downloadFile(csv.filename, csv.content, 'text/csv');
              toast('Payout Exported', `${payoutPreviews.length} advisor row(s) exported for Form 26Q / 16A.`);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Payout (.csv)
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Advisor
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard label="Active Advisors" value={String(payoutPreviews.length)} sub={`${advisors.length} total records`} accent="text-cyan-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Monthly Retainers" value={inr(totalRetainer)} sub="Pre-GST base fee" accent="text-indigo-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Tax Deducted" value={inr(totalTds)} sub="Professional/technical TDS u/s 194J" accent="text-amber-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Net Payout" value={inr(totalNet)} sub={`${pendingInvCount} invoices pending paid`} accent="text-emerald-400" cardCls={card} mutedCls={muted} />
      </div>
      <div className={`inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 ${dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'}`}>
        {([
          ['roster', `Advisors Roster (${advisors.length})`],
          ['reimbursements', `Reimbursement (${reimbursements.length})`],
          ['payouts', `Monthly Payouts (${invoices.length})`],
          ['form16a', `Quarterly Form 16A (${invoices.length})`],
        ] as const).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              tab === k ? 'bg-indigo-600 text-white shadow' : `${muted} hover:text-cyan-400`
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>
      {tab === 'roster' && (
        <div className="space-y-3">
          <AdvancedDataToolbar
            dark={dark}
            query={advisorList.query}
            onQueryChange={advisorList.setQuery}
            placeholder="Search advisors by name, ID, PAN, role, client... (e.g. state:mh fee:>50000)"
            tokenHint="Use state:, client:, pan:, fee:>50000 combined with any keywords."
            totalCount={advisors.length}
            filteredCount={advisorList.filtered.length}
            activeFilterCount={advisorList.activeFilterCount}
            onResetAll={advisorList.resetAll}
            facets={advisorFilterConfig.facets}
            facetValues={advisorList.facetValues}
            onFacetChange={advisorList.setFacet}
            numericLabel="Retainer Fee (₹)"
            numMin={advisorList.numMin}
            numMax={advisorList.numMax}
            onNumMinChange={advisorList.setNumMin}
            onNumMaxChange={advisorList.setNumMax}
            cohorts={advisorFilterConfig.cohorts.map((c) => ({
              id: c.id,
              label: c.label,
              count: advisorList.cohortCounts[c.id],
            }))}
            activeCohortId={advisorList.cohortId}
            onCohortChange={advisorList.setCohortId}
          />
        {advisorList.pagedItems.length > 0 && (
          <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${card}`}>
            <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={
                  advisorList.pagedItems.length > 0 &&
                  advisorList.pagedItems.every((a) => selAdvisorIds.includes(a.id))
                }
                onChange={(e) =>
                  setSelAdvisorIds(
                    e.target.checked ? advisorList.pagedItems.map((a) => a.id) : []
                  )
                }
              />
              <span>Select Page ({selAdvisorIds.length} selected)</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canApproveAdvisor || selAdvisorIds.length === 0}
                onClick={() => {
                  const chosen = advisors.filter((a) => selAdvisorIds.includes(a.id));
                  handleBulkPushToPayout(chosen);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Bulk Push to Payout ({selAdvisorIds.length})
              </button>
              <button
                type="button"
                disabled={selAdvisorIds.length === 0}
                onClick={() => {
                  const chosen = advisors
                    .filter((a) => selAdvisorIds.includes(a.id))
                    .map((a) => ({ advisor: a }));
                  handleBulkBillAdvisorsToClient(chosen);
                  setSelAdvisorIds([]);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> Bulk Bill to Client ({selAdvisorIds.length})
              </button>
            </div>
          </div>
        )}
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-4 pr-2 py-3 w-8">Sel</th>
                  <th className="px-4 py-3 font-bold">Advisor &amp; ID</th>
                  <th className="px-3 py-3 font-bold">Domain &amp; PAN</th>
                  <th className="px-3 py-3 font-bold text-right">Retainer Fee</th>
                  <th className="px-3 py-3 font-bold text-center">GST / TDS</th>
                  <th className="px-3 py-3 font-bold text-right">Net Payable</th>
                  <th className="px-4 py-3 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {advisorList.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={`px-4 py-10 text-center ${muted}`}>
                      No advisors yet. Click <strong>Add Advisor</strong>.
                    </td>
                  </tr>
                ) : (
                  advisorList.pagedItems.map((a) => {
                    const mappedCli = clients.find((c) => c.id === a.clientId);
                    const p = computeConsultantPayout(a, activeCycle, undefined, { client: mappedCli });
                    const queuedCycleInv = invoices.find(
                      (inv) => inv.advisorId === a.id && inv.cycle === activeCycle && inv.status !== 'Rejected'
                    );
                    return (
                      <tr key={a.id} className={`hover:bg-cyan-500/5 ${selAdvisorIds.includes(a.id) ? 'bg-cyan-500/5' : ''}`}>
                        <td className="pl-4 pr-2 py-3">
                          <input
                            type="checkbox"
                            checked={selAdvisorIds.includes(a.id)}
                            onChange={(e) =>
                              setSelAdvisorIds((prev) =>
                                e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id)
                              )
                            }
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold">{a.fullName}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>{p.empCode} • {a.contractEndDate}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-cyan-400">{a.role}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>{a.panNumber || 'PAN Pending'}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono">{inr(p.retainerFee)}</td>
                        <td className="px-3 py-3 text-center font-mono text-[10px]">
                          {a.consultantGstRegistered ? '+18% GST' : 'No GST'} • {p.tds194jRate}% TDS
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-extrabold text-emerald-400">{inr(p.netPayable)}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {queuedCycleInv ? (
                              <button
                                type="button"
                                onClick={() => setTab('payouts')}
                                title={`Moved to Monthly Payouts (${queuedCycleInv.invoiceNo}) — click to view`}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2 py-1 text-[10px] font-bold text-emerald-400 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" /> In Payout
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCreateCycleInvoice(a)}
                                className="rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 px-2 py-1 text-[10px] font-bold text-emerald-300 cursor-pointer"
                              >
                                + Invoice
                              </button>
                            )}
                            {mappedCli && a.clientId !== 'INTERNAL' && (
                              <button
                                type="button"
                                onClick={() => openClientBillModal(a)}
                                title={`Generate Client Billing Invoice for ${mappedCli.name}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 px-2 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                              >
                                <Receipt className="w-3 h-3" /> Bill Client
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setVaultAdvisorId(a.id)}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr} text-emerald-400 hover:border-emerald-500`}
                              title="Open Advisor Document Vault (Synced with Advisor Portal — Verified Docs Lock Automatically)"
                            >
                              Vault
                            </button>
                            {a.advisorOnboardingStage && a.advisorOnboardingStage !== 'Active' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const order: Array<NonNullable<Associate['advisorOnboardingStage']>> = [
                                    'Invited',
                                    'KYC Pending',
                                    'Agreement Signed',
                                    'Active',
                                  ];
                                  const idx = order.indexOf(a.advisorOnboardingStage ?? 'Invited');
                                  const nextStage = order[Math.min(order.length - 1, idx + 1)];
                                  updateBundle((prev) => ({
                                    ...prev,
                                    advisors: prev.advisors.map((x) =>
                                      x.id === a.id ? { ...x, advisorOnboardingStage: nextStage } : x
                                    ),
                                  }));
                                  toast('Onboarding Stage Updated', `${a.fullName} → ${nextStage}.`);
                                }}
                                className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                                title="Click to advance Advisor Onboarding Stage"
                              >
                                {a.advisorOnboardingStage} →
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => downloadFile(`Apxio_Consultant_Agreement_${p.empCode}.txt`, buildConsultancyAgreementText(a, agencyProfile), 'text/plain')}
                              className={`rounded-lg border p-1.5 cursor-pointer ${bdr}`}
                              title="Download Consultant Agreement"
                            >
                              <FileText className="w-3.5 h-3.5 text-cyan-400" />
                            </button>
                            <button type="button" onClick={() => openEdit(a)} className={`rounded-lg border p-1.5 cursor-pointer ${bdr}`} title="Edit Advisor">
                              <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                            </button>
                            <SuperAdminDeleteButton
                              title="Remove Advisor (Super Admin only)"
                              onConfirmDelete={() => {
                                if (!canDeleteRecord(activeUser)) return;
                                updateBundle((prev) => ({
                                  ...prev,
                                  advisors: prev.advisors.filter((x) => x.id !== a.id),
                                  invoices: prev.invoices.filter((inv) => inv.advisorId !== a.id),
                                  reimbursements: prev.reimbursements.filter((r) => r.advisorId !== a.id),
                                }));
                                logAudit(activeUser.fullName, `Deleted Advisor ${a.fullName} (${a.empCode})`);
                                toast('Advisor Removed', `${a.fullName} removed from Advisors store.`, 'warning');
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <AdvancedPaginationBar
            dark={dark}
            page={advisorList.page}
            totalPages={advisorList.totalPages}
            pageSize={advisorList.pageSize}
            filteredCount={advisorList.filtered.length}
            onPageChange={advisorList.setPage}
            onPageSizeChange={advisorList.setPageSize}
          />
        </div>
        </div>
      )}
      {tab === 'reimbursements' && (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${card}`}>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    reimbursements.length > 0 &&
                    reimbursements.every((r) => selReimbIds.includes(r.id))
                  }
                  onChange={(e) =>
                    setSelReimbIds(e.target.checked ? reimbursements.map((r) => r.id) : [])
                  }
                />
                <span>Select All ({reimbursements.length})</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setReimbForm({
                    advisorId: advisors[0]?.id ?? '',
                    category: 'Travel & Conveyance',
                    expenseDate: getTodayIso(),
                    amount: 0,
                    description: '',
                  });
                  setReimbModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Claim
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canApproveAdvisor || selReimbIds.length === 0}
                onClick={() => {
                  const idSet = new Set(selReimbIds);
                  updateBundle((p) => ({
                    ...p,
                    reimbursements: (p.reimbursements ?? []).map((x) =>
                      idSet.has(x.id) && x.status === 'Submitted'
                        ? { ...x, status: 'Approved', approvedBy: activeUser.fullName }
                        : x
                    ),
                  }));
                  logAudit(activeUser.fullName, `Bulk approved ${selReimbIds.length} advisor reimbursement(s)`);
                  toast('Bulk Approved', `Approved selected reimbursement claim(s).`);
                  setSelReimbIds([]);
                }}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                Approve ({selReimbIds.length})
              </button>
              <button
                type="button"
                disabled={!canApproveAdvisor || selReimbIds.length === 0}
                onClick={() => {
                  const idSet = new Set(selReimbIds);
                  const today = getTodayIso();
                  updateBundle((p) => ({
                    ...p,
                    reimbursements: (p.reimbursements ?? []).map((x) =>
                      idSet.has(x.id) && (x.status === 'Submitted' || x.status === 'Approved')
                        ? { ...x, status: 'Paid', paidOn: today, utrRef: x.utrRef || `UTR${Date.now().toString().slice(-8)}` }
                        : x
                    ),
                  }));
                  logAudit(activeUser.fullName, `Bulk marked ${selReimbIds.length} advisor reimbursement(s) Paid`);
                  toast('Marked Paid', `Marked selected reimbursement claim(s) Paid.`);
                  setSelReimbIds([]);
                }}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                Mark Paid ({selReimbIds.length})
              </button>
              <button
                type="button"
                disabled={selReimbIds.length === 0}
                onClick={() =>
                  handleBillReimbursementsToClient(
                    reimbursements.filter((r) => selReimbIds.includes(r.id))
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> Bill to Client ({selReimbIds.length})
              </button>
            </div>
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-4 pr-2 py-3 w-8">Sel</th>
                    <th className="px-3 py-3 font-bold">Advisor &amp; Client</th>
                    <th className="px-3 py-3 font-bold">Category &amp; Details</th>
                    <th className="px-3 py-3 font-bold text-right">Claim Amt</th>
                    <th className="px-3 py-3 font-bold text-right">Client Reimb. Fee</th>
                    <th className="px-3 py-3 font-bold text-right">Client Billable</th>
                    <th className="px-3 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {reimbursements.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-10 text-center ${muted}`}>
                        No advisor reimbursement claims yet. Click <strong>Add Claim</strong> or submit from the <strong>Advisor Portal → Reimbursement</strong> tab.
                      </td>
                    </tr>
                  ) : (
                    reimbursements.map((r) => (
                      <tr key={r.id} className={selReimbIds.includes(r.id) ? 'bg-cyan-500/5' : ''}>
                        <td className="pl-4 pr-2 py-3">
                          <input
                            type="checkbox"
                            checked={selReimbIds.includes(r.id)}
                            onChange={(e) =>
                              setSelReimbIds((prev) =>
                                e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-bold">{r.advisorName}</div>
                          <div className={`text-[10px] ${muted}`}>{r.clientName || 'Internal Advisory'} • {r.cycle}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-cyan-400">{r.category}</div>
                          <div className={`text-[10px] ${muted}`}>{r.expenseDate} • {r.description}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold">{inr(r.amount)}</td>
                        <td className="px-3 py-3 text-right font-mono text-[11px]">
                          {inr(r.clientReimbFeeAmount)} <span className={muted}>({r.clientReimbFeePercent}%)</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-emerald-400">
                          {r.clientBillableTotal > 0 ? inr(r.clientBillableTotal) : '—'}
                          {r.billedInvoiceNo && (
                            <div className="text-[9px] text-indigo-300 font-normal">{r.billedInvoiceNo}</div>
                          )}
                        </td>
                        <td className="px-3 py-3"><StatusPill status={r.status} /></td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          {r.status === 'Submitted' && canApproveAdvisor && (
                            <button
                              type="button"
                              onClick={() =>
                                updateBundle((p) => ({
                                  ...p,
                                  reimbursements: (p.reimbursements ?? []).map((x) =>
                                    x.id === r.id ? { ...x, status: 'Approved', approvedBy: activeUser.fullName } : x
                                  ),
                                }))
                              }
                              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {!r.billedInvoiceNo && r.clientId && r.clientId !== 'INTERNAL' && (
                            <button
                              type="button"
                              onClick={() => handleBillReimbursementsToClient([r])}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 px-2 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                            >
                              <Receipt className="w-3 h-3" /> Bill Client
                            </button>
                          )}
                          {(r.status === 'Approved' || r.status === 'Paid') && isSuperAdminUser && (
                            <button
                              type="button"
                              onClick={() =>
                                updateBundle((p) => ({
                                  ...p,
                                  reimbursements: (p.reimbursements ?? []).map((x) =>
                                    x.id === r.id ? { ...x, status: 'Submitted', paidOn: undefined, utrRef: undefined } : x
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Reverse
                            </button>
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
      {tab === 'payouts' && (
        <div className="space-y-3">
          {invoices.length > 0 && (
            <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${card}`}>
              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={invoices.length > 0 && invoices.every((i) => selInvIds.includes(i.id))}
                  onChange={(e) => setSelInvIds(e.target.checked ? invoices.map((i) => i.id) : [])}
                />
                <span>Select All ({invoices.length})</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canApproveAdvisor || selInvIds.length === 0}
                  onClick={() => {
                    const idSet = new Set(selInvIds);
                    updateBundle((p) => ({
                      ...p,
                      invoices: p.invoices.map((x) =>
                        idSet.has(x.id) && x.status === 'Submitted' ? { ...x, status: 'Approved' } : x
                      ),
                    }));
                    logAudit(activeUser.fullName, `Bulk approved ${selInvIds.length} advisor invoice(s)`);
                    toast('Bulk Approved', `Approved selected advisor invoice(s).`);
                    setSelInvIds([]);
                  }}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Bulk Approve ({selInvIds.length})
                </button>
                <button
                  type="button"
                  disabled={!canApproveAdvisor || selInvIds.length === 0}
                  onClick={() => {
                    const idSet = new Set(selInvIds);
                    const today = getTodayIso();
                    updateBundle((p) => ({
                      ...p,
                      invoices: p.invoices.map((x) =>
                        idSet.has(x.id) && (x.status === 'Submitted' || x.status === 'Approved')
                          ? { ...x, status: 'Paid', paidOn: today, utrRef: x.utrRef || `UTR${Date.now().toString().slice(-8)}` }
                          : x
                      ),
                    }));
                    logAudit(activeUser.fullName, `Bulk marked ${selInvIds.length} advisor invoice(s) as Paid`);
                    toast('Bulk Marked Paid', `Marked selected advisor invoice(s) Paid.`);
                    setSelInvIds([]);
                  }}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Bulk Mark Paid ({selInvIds.length})
                </button>
                <button
                  type="button"
                  disabled={!canApproveAdvisor || selInvIds.length === 0}
                  onClick={() => {
                    const idSet = new Set(selInvIds);
                    updateBundle((p) => ({
                      ...p,
                      invoices: p.invoices.map((x) =>
                        idSet.has(x.id) && x.status === 'Submitted' ? { ...x, status: 'Rejected' } : x
                      ),
                    }));
                    logAudit(activeUser.fullName, `Bulk rejected ${selInvIds.length} advisor invoice(s)`);
                    toast('Bulk Rejected', `Rejected selected submitted invoice(s).`, 'warning');
                    setSelInvIds([]);
                  }}
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Bulk Reject ({selInvIds.length})
                </button>
                <button
                  type="button"
                  disabled={selInvIds.length === 0}
                  onClick={() => {
                    const items = invoices
                      .filter((x) => selInvIds.includes(x.id))
                      .map((inv) => {
                        const adv = advisors.find((a) => a.id === inv.advisorId);
                        return adv ? { advisor: adv, sourceInv: inv } : null;
                      })
                      .filter((x): x is { advisor: Associate; sourceInv: AdvisorInvoiceRecord } => Boolean(x));
                    handleBulkBillAdvisorsToClient(items);
                    setSelInvIds([]);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5" /> Bulk Bill to Client ({selInvIds.length})
                </button>
              </div>
            </div>
          )}
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-4 pr-2 py-3 w-8">Sel</th>
                    <th className="px-3 py-3 font-bold">Invoice &amp; Advisor</th>
                    <th className="px-3 py-3 font-bold">Cycle</th>
                    <th className="px-3 py-3 font-bold text-right">Base + GST</th>
                    <th className="px-3 py-3 font-bold text-right">TDS</th>
                    <th className="px-3 py-3 font-bold text-right">Net Payable</th>
                    <th className="px-3 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {invoices.length === 0 ? (
                    <tr><td colSpan={8} className={`px-4 py-8 text-center ${muted}`}>No advisor invoices yet. Click <strong>+ Invoice</strong> on a roster row or submit from the Advisor Portal.</td></tr>
                  ) : (
                    invoices.map((inv) => (
                      <tr key={inv.id} className={selInvIds.includes(inv.id) ? 'bg-cyan-500/5' : ''}>
                        <td className="pl-4 pr-2 py-3">
                          <input
                            type="checkbox"
                            checked={selInvIds.includes(inv.id)}
                            onChange={(e) =>
                              setSelInvIds((prev) =>
                                e.target.checked ? [...prev, inv.id] : prev.filter((id) => id !== inv.id)
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-3"><div className="font-mono font-bold">{inv.invoiceNo}</div><div className={`text-[10px] ${muted}`}>{inv.advisorName}</div></td>
                        <td className="px-3 py-3">{inv.cycle}</td>
                        <td className="px-3 py-3 text-right font-mono">{inr(inv.grossInvoiceValue)}</td>
                        <td className="px-3 py-3 text-right font-mono text-amber-400">-{inr(inv.tdsAmount)}</td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-emerald-400">{inr(inv.netPayable)}</td>
                        <td className="px-3 py-3"><StatusPill status={inv.status} /></td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          {inv.status === 'Submitted' && (
                            <button
                              type="button"
                              disabled={!canApproveAdvisor}
                              onClick={() => updateBundle((p) => ({ ...p, invoices: p.invoices.map((x) => x.id === inv.id ? { ...x, status: 'Approved' } : x) }))}
                              className="rounded-lg bg-indigo-600 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {(inv.status === 'Submitted' || inv.status === 'Approved') && (
                            <button
                              type="button"
                              disabled={!canApproveAdvisor}
                              onClick={() => updateBundle((p) => ({ ...p, invoices: p.invoices.map((x) => x.id === inv.id ? { ...x, status: 'Paid', paidOn: getTodayIso(), utrRef: x.utrRef || `UTR${Date.now().toString().slice(-8)}` } : x) }))}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Mark Paid
                            </button>
                          )}
                          {(inv.status === 'Approved' || inv.status === 'Paid') && isSuperAdminUser && (
                            <button
                              type="button"
                              onClick={() => handleReversePayoutInvoice(inv)}
                              title="Reverse back to Submitted (Super Admin only)"
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Reverse
                            </button>
                          )}
                          {(() => {
                            const adv = advisors.find((x) => x.id === inv.advisorId);
                            const mapped = adv && adv.clientId !== 'INTERNAL' ? clients.find((c) => c.id === adv.clientId) : undefined;
                            if (!adv || !mapped) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => openClientBillModal(adv, inv)}
                                title={`Bill ${mapped.name} for this advisor invoice`}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 px-2 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                              >
                                <Receipt className="w-3 h-3" /> Bill Client
                              </button>
                            );
                          })()}
                          <SuperAdminDeleteButton
                            title="Delete Advisor Invoice (Super Admin only)"
                            onConfirmDelete={() => {
                              if (!canDeleteRecord(activeUser)) return;
                              updateBundle((p) => ({ ...p, invoices: p.invoices.filter((x) => x.id !== inv.id) }));
                              logAudit(activeUser.fullName, `Deleted advisor invoice ${inv.invoiceNo}`);
                              toast('Invoice Deleted', `Removed ${inv.invoiceNo}.`, 'warning');
                            }}
                          />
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
      {tab === 'form16a' && (
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3 font-bold">Advisor</th>
                  <th className="px-3 py-3 font-bold">Invoice / Cycle</th>
                  <th className="px-3 py-3 font-bold">Quarter</th>
                  <th className="px-3 py-3 font-bold text-right">TDS Deducted</th>
                  <th className="px-3 py-3 font-bold">Form 16A</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {invoices.length === 0 ? (
                  <tr><td colSpan={6} className={`px-4 py-8 text-center ${muted}`}>No quarterly TDS certificate records yet.</td></tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-3 font-bold">{inv.advisorName}</td>
                      <td className="px-3 py-3 font-mono text-[11px]">{inv.invoiceNo} ({inv.cycle})</td>
                      <td className="px-3 py-3">{inv.form16AQuarter || getQuarterLabelForCycle(inv.cycle)}</td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-amber-400">{inr(inv.tdsAmount)}</td>
                      <td className="px-3 py-3"><StatusPill status={inv.form16AStatus || 'Pending'} /></td>
                      <td className="px-4 py-3 text-right">
                        {inv.form16AStatus !== 'Issued' && (
                          <button
                            type="button"
                            onClick={() => updateBundle((p) => ({ ...p, invoices: p.invoices.map((x) => x.id === inv.id ? { ...x, form16AStatus: 'Issued' } : x) }))}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Mark Issued
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {modalOpen && (
        <Modal
          title={editingId ? `Edit Advisor — ${draft.fullName}` : 'Add Advisor / Independent Consultant'}
          subtitle="Monthly retainer payout — TDS u/s 194J applied on base fee excluding GST (no EPF/ESIC/PT/LWF)"
          onClose={() => setModalOpen(false)}
          dark={dark}
          maxW="max-w-xl"
        >
          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className={labelCls}>Full Name (As per Aadhaar Card) *</label>
                <input required value={draft.fullName} onChange={(e) => setDraft({ ...draft, fullName: e.target.value })} className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
              </div>
              <div>
                <label className={labelCls}>
                  {activeUser.role === 'Super Admin' ? 'Advisor ID (Auto / Super Admin Custom)' : 'Advisor ID (Auto-Allotted)'}
                </label>
                <input
                  value={draft.empCode}
                  disabled={activeUser.role !== 'Super Admin'}
                  placeholder="Auto (ADV101+)"
                  onChange={(e) => {
                    if (activeUser.role !== 'Super Admin') return;
                    setDraft({ ...draft, empCode: e.target.value.toUpperCase() });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 font-mono disabled:opacity-60 ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Advisory Role / Scope</label>
                <input list="master-advisor-roles" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
                {masterAdvisorRoles.length > 0 && (
                  <datalist id="master-advisor-roles">
                    {masterAdvisorRoles.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                )}
              </div>
              <div>
                <label className={labelCls}>State</label>
                <select value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value as IndianState })} className={`w-full rounded-xl border px-3 py-2 ${inp}`}>
                  {STATES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Monthly Retainer Fee (₹, pre-GST) *</label>
                <NumberInput min={0} value={draft.monthlyRetainerFee ?? draft.monthlyGross} onValueChange={(v) => setDraft({ ...draft, monthlyRetainerFee: Math.max(0, v), monthlyGross: Math.max(0, v) })} className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`} />
              </div>
              <div>
                <label className={labelCls}>TDS Rate (% — Professional/Technical)</label>
                <NumberInput min={0} max={30} value={draft.tds194jRate ?? 10} onValueChange={(v) => setDraft({ ...draft, tds194jRate: Math.min(30, Math.max(0, v)) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
              <div>
                <label className={labelCls}>PAN Number</label>
                <input maxLength={10} value={draft.panNumber} onChange={(e) => setDraft({ ...draft, panNumber: e.target.value.toUpperCase().slice(0, 10) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
              <div>
                <label className={labelCls}>Mapped Client Account (Optional)</label>
              <select
                value={draft.clientId || 'INTERNAL'}
                onChange={(e) => {
                  const cid = e.target.value;
                  const cli = clients.find((c) => c.id === cid);
                  setDraft({
                    ...draft,
                    clientId: cid,
                    clientName: cli ? cli.name : 'Apxio Advisory',
                  });
                }}
                className={`w-full rounded-xl border px-3 py-2 mb-2 ${inp}`}
              >
                <option value="INTERNAL">Apxio Advisory (Internal)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.state})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Bank Account No.</label>
                <input value={draft.bankAccountNumber ?? ''} onChange={(e) => setDraft({ ...draft, bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
              <div>
                <label className={labelCls}>IFSC Code</label>
                <input maxLength={11} value={draft.ifscCode} onChange={(e) => setDraft({ ...draft, ifscCode: e.target.value.toUpperCase().slice(0, 11) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
              <div className="flex flex-col justify-end gap-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={Boolean(draft.consultantGstRegistered)} onChange={(e) => setDraft({ ...draft, consultantGstRegistered: e.target.checked })} />
                  GST-Registered (+18% on invoice)
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button type="button" onClick={() => setModalOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer">
                {editingId ? 'Save Advisor' : 'Add Advisor'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {bulkAdvOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Bulk Import / Export Advisors & Consultants (.XLSX / .CSV)"
          subtitle="Multi-sheet Excel template with live State/Client/GST dropdowns & 2 example rows"
          filePrefix="Apxio_Advisors"
          allowUpsertModes={false}
          schema={ADVISOR_BULK_SCHEMA}
          dynamicOptions={{ ClientId: ['INTERNAL', ...clients.map((c) => c.id)] }}
          exportCurrentRows={advisors.map((a) => ({
            FullName: a.fullName,
            Role: a.role,
            MonthlyRetainerFee: a.monthlyRetainerFee ?? a.monthlyGross,
            State: a.state,
            ClientId: a.clientId || 'INTERNAL',
            Tds194jRate: a.tds194jRate ?? 10,
            GstRegistered: a.consultantGstRegistered ? 'true' : 'false',
            ConsultantGstin: a.consultantGstin ?? '',
            PAN: a.panNumber,
            Mobile: a.mobileNumber ?? '',
            Email: a.email ?? '',
            BankAccountNumber: a.bankAccountNumber ?? '',
            IFSC: a.ifscCode,
            ContractEndDate: a.contractEndDate,
          }))}
          onEvaluateRow={(row) => {
            const v = row.values;
            const pan = (v.PAN || '').trim().toUpperCase();
            const mob = normalizeMobile(v.Mobile || '');
            const dup = advisors.find(
              (a) =>
                (pan.length === 10 && a.panNumber.toUpperCase() === pan) ||
                (mob.length === 10 && normalizeMobile(a.mobileNumber || '') === mob)
            );
            if (dup) {
              return {
                rowNumber: row.rowNumber,
                action: 'skip',
                status: 'blocked',
                primaryLabel: dup.fullName,
                secondaryLabel: `PAN ${pan} already registered`,
                changedFields: [],
                notes: ['Blocked: Advisor already exists'],
              };
            }
            const fee = parseNumCell(v.MonthlyRetainerFee);
            const notes: string[] = [];
            let blocked = false;
            if (!v.FullName) { blocked = true; notes.push('Missing FullName'); }
            if (!fee || fee <= 0) { blocked = true; notes.push('Invalid MonthlyRetainerFee'); }
            return {
              rowNumber: row.rowNumber,
              action: 'create',
              status: blocked ? 'blocked' : notes.length > 0 ? 'warning' : 'valid',
              primaryLabel: v.FullName || `Row ${row.rowNumber}`,
              secondaryLabel: `${v.Role || 'Advisor'} • ${fee ? inr(fee) : '—'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows) => {
            const added: Associate[] = [];
            rows.forEach((row) => {
              const v = row.values;
              const fee = Math.round(parseNumCell(v.MonthlyRetainerFee) ?? 0);
              if (!v.FullName || fee <= 0) return;
              const effState = (v.State as IndianState) || 'Maharashtra';
              const mintedCode = mintAdvisorId([
                ...advisors.map((a) => a.empCode),
                ...added.map((a) => a.empCode),
              ]);
              const base = makeBlankAdvisor(effState, mintedCode);
              const matchedCli = clients.find(
                (c) => c.id === v.ClientId || c.name.toLowerCase() === (v.ClientId || '').toLowerCase()
              );
              const bankClean = (v.BankAccountNumber || '').replace(/\D/g, '').slice(0, 18);
              added.push({
                ...base,
                fullName: v.FullName.trim(),
                role: v.Role || 'Senior Advisor',
                monthlyRetainerFee: fee,
                monthlyGross: fee,
                salaryStructure: { basic: fee, hra: 0, specialAllowance: 0, customComponents: [] },
                state: effState,
                clientId: matchedCli ? matchedCli.id : 'INTERNAL',
                clientName: matchedCli ? matchedCli.name : 'Apxio Advisory',
                tds194jRate: Math.min(30, Math.max(0, parseNumCell(v.Tds194jRate) ?? 10)),
                consultantGstRegistered: parseBoolCell(v.GstRegistered) ?? false,
                consultantGstin: (v.ConsultantGstin || '').trim().toUpperCase(),
                panNumber: (v.PAN || '').trim().toUpperCase().slice(0, 10),
                mobileNumber: normalizeMobile(v.Mobile || ''),
                email: v.Email || '',
                bankAccountNumber: bankClean,
                bankAccountLast4: bankClean.slice(-4),
                ifscCode: (v.IFSC || '').trim().toUpperCase().slice(0, 11),
                contractEndDate: parseDateCell(v.ContractEndDate) || base.contractEndDate,
              });
            });
            if (added.length > 0) {
              updateBundle((prev) => ({ ...prev, advisors: [...added, ...prev.advisors] }));
              logAudit(activeUser.fullName, `Bulk imported ${added.length} Advisor(s)`);
              toast('Advisors Imported', `Added ${added.length} advisor(s) to isolated Advisors store.`);
            }
            setBulkAdvOpen(false);
          }}
          onClose={() => setBulkAdvOpen(false)}
        />
      )}
      {billModalAdvisor && (() => {
        const mappedClient = clients.find((c) => c.id === billModalAdvisor.clientId);
        if (!mappedClient) return null;
        const preview = computeConsultantPayout(billModalAdvisor, activeCycle, undefined, {
          client: mappedClient,
          reimbursementAmount: 0,
        });
        const meta = resolveClientBillingMeta(
          mappedClient,
          agencyProfile,
          billModalAdvisor.location,
          billPoNumber || undefined
        );
        const isSez = meta.gstType === 'SEZ-LUT (0%)';
        const gstAmt = isSez ? 0 : Math.round(preview.clientBillableSubtotal * 0.18);
        const grandTotal = preview.clientBillableSubtotal + gstAmt;
        const allPos = mappedClient.workLocations.flatMap((l) => l.pos.map((p) => ({ label: `${p.poNumber} (${l.label})`, value: p.poNumber })));
        return (
          <Modal
            dark={dark}
            title={`Generate Client Billing Invoice — ${billModalAdvisor.fullName}`}
            subtitle={`Proforma Tax Invoice for Advisor Fees to ${mappedClient.name} (${activeCycle}) • Pulls Client Service Fee`}
            onClose={() => setBillModalAdvisor(null)}
            maxW="max-w-lg"
          >
            <div className="space-y-3 text-xs">
              {allPos.length > 0 && (
                <div>
                  <label className={labelCls}>PO / SOW Number</label>
                  <select
                    value={billPoNumber}
                    onChange={(e) => setBillPoNumber(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                  >
                    {allPos.map((po) => (
                      <option key={po.value} value={po.value}>{po.label}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className={`rounded-xl border p-3 space-y-1.5 font-mono text-[11px] ${bdr}`}>
                <div className="flex justify-between">
                  <span className={muted}>Advisor Monthly Retainer</span>
                  <span>{inr(preview.retainerFee)}</span>
                </div>
                <div className="flex justify-between">
                  <span className={muted}>
                    Client Service Fee ({mappedClient.serviceFeeType === 'Fixed Fee / Associate'
                      ? 'Fixed'
                      : `${billModalAdvisor.engagementType === 'Transfer' ? mappedClient.transferMarkupPercent : mappedClient.markupPercent}%`})
                  </span>
                  <span>{inr(preview.clientServiceFee)}</span>
                </div>
                <div className={`flex justify-between border-t pt-1.5 ${bdr}`}>
                  <span className={muted}>Taxable Subtotal</span>
                  <span className="font-bold">{inr(preview.clientBillableSubtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className={muted}>GST ({meta.gstType} • {isSez ? '0%' : '18%'})</span>
                  <span>{inr(gstAmt)}</span>
                </div>
                <div className={`flex justify-between border-t pt-1.5 text-sm font-extrabold text-emerald-400 ${bdr}`}>
                  <span>Total Client Invoice</span>
                  <span>{inr(grandTotal)}</span>
                </div>
              </div>
              <div className={`text-[10px] ${muted}`}>
                Advisor payout TDS u/s 194J ({preview.tds194jRate}%) applies on {inr(preview.retainerFee + preview.reimbursementAmount)} = <strong className="text-amber-400">{inr(preview.tds194jAmount)}</strong>.
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBillModalAdvisor(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleGenerateClientInvoice}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5" /> Create Proforma Invoice
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
      {reimbModalOpen && (
        <Modal
          dark={dark}
          title="Add Advisor Reimbursement Claim"
          subtitle={`Client-billable based on mapped Client Reimbursement Service Fee % (${activeCycle})`}
          onClose={() => setReimbModalOpen(false)}
          maxW="max-w-lg"
        >
          <form onSubmit={handleAddAdvisorReimbursement} className="space-y-3 text-xs">
            <div>
              <label className={labelCls}>Advisor *</label>
              <select
                required
                value={reimbForm.advisorId}
                onChange={(e) => setReimbForm({ ...reimbForm, advisorId: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
              >
                {advisors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.empCode}) — {a.clientName}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Category *</label>
                <select
                  value={reimbForm.category}
                  onChange={(e) => setReimbForm({ ...reimbForm, category: e.target.value as AdvisorReimbursementCategory })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {(['Travel & Conveyance', 'Hotel & Stay', 'Client Meal / Per Diem', 'Telecom & Data', 'Miscellaneous'] as const).map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Expense Date *</label>
                <input
                  type="date"
                  required
                  value={reimbForm.expenseDate}
                  onChange={(e) => setReimbForm({ ...reimbForm, expenseDate: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Claim Amount (₹) *</label>
                <NumberInput
                  min={1}
                  value={reimbForm.amount}
                  onValueChange={(v) => setReimbForm({ ...reimbForm, amount: Math.max(0, Math.round(v)) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Description</label>
                <input
                  value={reimbForm.description}
                  onChange={(e) => setReimbForm({ ...reimbForm, description: e.target.value })}
                  placeholder="e.g. Client site visit cab & flight"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReimbModalOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                Cancel
              </button>
              <button type="submit" className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer">
                Submit Claim
              </button>
            </div>
          </form>
        </Modal>
      )}
      {quickInviteOpen && (
        <Modal
          title="Advisor Onboarding Initiator (<60s Self-Onboarding)"
          subtitle="SOW, Engagement Model, Sec. 194J / LDC, GST RCMDOM/RCMIMP Flag & Independent Contractor Declaration"
          onClose={() => setQuickInviteOpen(false)}
          dark={dark}
          maxW="max-w-2xl"
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Full Name *</label>
                <input
                  value={quickInviteForm.fullName}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, fullName: e.target.value }))}
                  placeholder="e.g. Dr. Vivek Kulkarni"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Email or 10-Digit Mobile *</label>
                <input
                  value={quickInviteForm.contact}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, contact: e.target.value }))}
                  placeholder="advisor@domain.com / 9820012345"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Engagement Model</label>
                <select
                  value={quickInviteForm.engagementModel}
                  onChange={(e) =>
                    setQuickInviteForm((p) => ({
                      ...p,
                      engagementModel: e.target.value as 'Fixed Monthly Retainer' | 'Milestone / Deliverable-Based' | 'Per-Day / Hourly',
                    }))
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-semibold ${inp}`}
                >
                  <option value="Fixed Monthly Retainer">Fixed Monthly Retainer</option>
                  <option value="Milestone / Deliverable-Based">Milestone / Deliverable-Based</option>
                  <option value="Per-Day / Hourly">Per-Day / Hourly Advisory</option>
                </select>
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Monthly Retainer / Fee Cap (₹) *</label>
                <NumberInput
                  min={1000}
                  allowDecimal={false}
                  value={quickInviteForm.retainerFee}
                  onValueChange={(v) => setQuickInviteForm((p) => ({ ...p, retainerFee: Math.max(0, v || 0) }))}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>TDS Section (194J / ITA 2025)</label>
                <select
                  value={quickInviteForm.tdsRate}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, tdsRate: Number(e.target.value) === 2 ? 2 : 10 }))}
                  className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                >
                  <option value={10}>194J(b) — 10% Professional (CA/Legal/Mgmt)</option>
                  <option value={2}>194J(a) — 2% Technical / IT Advisory</option>
                </select>
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>GST / RCM Self-Invoice Classification</label>
                <select
                  value={quickInviteForm.rcmMode}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, rcmMode: e.target.value as 'NONE' | 'RCMDOM' | 'RCMIMP' }))}
                  className={`w-full rounded-xl border px-3 py-2 font-semibold ${inp}`}
                >
                  <option value="NONE">GST Registered / Standard (No RCM)</option>
                  <option value="RCMDOM">Unregistered Domestic (URP — RCMDOM v1.2)</option>
                  <option value="RCMIMP">Overseas Consultant (Import — RCMIMP v1.2)</option>
                </select>
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Mapped Client / Internal</label>
                <select
                  value={quickInviteForm.clientId}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, clientId: e.target.value }))}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="INTERNAL">Apxio Advisory (Internal)</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Contract End Date</label>
                <input
                  type="date"
                  value={quickInviteForm.contractEndDate}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, contractEndDate: e.target.value }))}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Scope of Work (SOW) &amp; Deliverable Summary</label>
              <input
                value={quickInviteForm.sowSummary}
                onChange={(e) => setQuickInviteForm((p) => ({ ...p, sowSummary: e.target.value }))}
                placeholder="e.g. Monthly GST/TDS compliance sign-off & quarterly Form 138/140 review"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            {/* Optional Lower Deduction Certificate (LDC u/s 197 / ITA 2025) */}
            <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
              <div className="text-[11px] font-bold text-cyan-400">
                Optional: Lower TDS Deduction Certificate (LDC u/s 197 / ITA 2025)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={quickInviteForm.ldcCertNo}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, ldcCertNo: e.target.value.toUpperCase() }))}
                  placeholder="LDC Cert No. (Optional)"
                  className={`rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
                <NumberInput
                  min={0}
                  max={10}
                  step={0.5}
                  value={quickInviteForm.ldcRate}
                  onValueChange={(v) => setQuickInviteForm((p) => ({ ...p, ldcRate: Math.max(0, Math.min(10, v || 0)) }))}
                  placeholder="LDC Rate %"
                  className={`rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
                <input
                  type="date"
                  value={quickInviteForm.ldcValidTo}
                  onChange={(e) => setQuickInviteForm((p) => ({ ...p, ldcValidTo: e.target.value }))}
                  className={`rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
            </div>
            <div className={`rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200`}>
              <strong>Independent Contractor Safeguard:</strong> Auto-stamps non-employee declaration (exempt from EPF, ESIC, Gratuity, attendance &amp; employee ID cards) and prepares a self-onboarding invite link.
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => setQuickInviteOpen(false)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!quickInviteForm.fullName.trim() || !quickInviteForm.contact.trim()}
                onClick={() => {
                  const isEmail = quickInviteForm.contact.includes('@');
                  const matchedCli = clients.find((c) => c.id === quickInviteForm.clientId);
                  const newId = mintId('adv');
                  const empCode = `ADV-${String(advisors.length + 101)}`;
                  const effTdsRate = quickInviteForm.ldcCertNo.trim() && quickInviteForm.ldcRate > 0 ? quickInviteForm.ldcRate : quickInviteForm.tdsRate;
                  const newAdvisor: Associate = {
                    ...makeBlankAdvisor(agencyProfile.state || 'Maharashtra'),
                    id: newId,
                    empCode,
                    fullName: quickInviteForm.fullName.trim(),
                    email: isEmail ? quickInviteForm.contact.trim().toLowerCase() : '',
                    mobileNumber: isEmail ? '' : normalizeMobile(quickInviteForm.contact),
                    monthlyRetainerFee: quickInviteForm.retainerFee,
                    monthlyGross: quickInviteForm.retainerFee,
                    salaryStructure: { basic: quickInviteForm.retainerFee, hra: 0, specialAllowance: 0, customComponents: [] },
                    tds194jRate: effTdsRate,
                    consultantGstRegistered: quickInviteForm.rcmMode === 'NONE',
                    clientId: matchedCli ? matchedCli.id : 'INTERNAL',
                    clientName: matchedCli ? matchedCli.name : 'Apxio Advisory',
                    contractEndDate: quickInviteForm.contractEndDate || '2027-12-31',
                    advisorEngagementModel: quickInviteForm.engagementModel,
                    advisorSowSummary: quickInviteForm.sowSummary.trim() || undefined,
                    advisorOnboardingStage: 'Invited',
                    advisorRcmMode: quickInviteForm.rcmMode,
                    advisorLdcCertNo: quickInviteForm.ldcCertNo.trim() || undefined,
                    advisorLdcRate: quickInviteForm.ldcCertNo.trim() ? quickInviteForm.ldcRate : undefined,
                    advisorLdcValidTo: quickInviteForm.ldcValidTo || undefined,
                  };
                  updateBundle((prev) => ({ ...prev, advisors: [newAdvisor, ...prev.advisors] }));
                  const inviteLink = `${typeof window !== 'undefined' ? window.location.origin : 'https://app.apxio.in'}/advisor-invite/${empCode}`;
                  const agText = [
                    buildConsultancyAgreementText(newAdvisor, agencyProfile),
                    '',
                    '--- ADVISOR SELF-ONBOARDING PACK & INDEPENDENT CONTRACTOR DECLARATION ---',
                    `Invite Link       : ${inviteLink}`,
                    `Engagement Model  : ${quickInviteForm.engagementModel}`,
                    `SOW / Deliverables: ${quickInviteForm.sowSummary || 'As per monthly engagement schedule'}`,
                    `GST / RCM Mode    : ${quickInviteForm.rcmMode}`,
                    quickInviteForm.ldcCertNo ? `LDC Certificate   : ${quickInviteForm.ldcCertNo} (${quickInviteForm.ldcRate}% till ${quickInviteForm.ldcValidTo || 'FY End'})` : 'LDC Certificate   : Standard Sec. 194J',
                    'Declaration       : Independent 194J vendor. No employer-employee relationship, EPF, ESIC, Gratuity, or employee ID card applies.',
                  ].join('\r\n');
                  downloadFile(`Advisor_Onboarding_Pack_${empCode}.txt`, agText, 'text/plain');
                  logAudit(activeUser.fullName, `Initiated Advisor onboarding for ${newAdvisor.fullName} (${empCode}, ${quickInviteForm.engagementModel}, RCM: ${quickInviteForm.rcmMode})`);
                  toast('Advisor Onboarding Initiated', `${newAdvisor.fullName} (${empCode}) invited & onboarding pack downloaded.`);
                  setQuickInviteOpen(false);
                  setQuickInviteForm({
                    fullName: '', contact: '', retainerFee: 60_000, tdsRate: 10, clientId: 'INTERNAL',
                    contractEndDate: '2027-12-31', engagementModel: 'Fixed Monthly Retainer',
                    sowSummary: '', rcmMode: 'NONE', ldcCertNo: '', ldcRate: 0, ldcValidTo: '',
                  });
                }}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Initiate &amp; Download Invite Pack
              </button>
            </div>
          </div>
        </Modal>
      )}
      {(() => {
        const targetAdv = vaultAdvisorId ? advisors.find((x) => x.id === vaultAdvisorId) : null;
        return (
          <SlideOverDrawer
            open={Boolean(targetAdv)}
            title={targetAdv ? `Advisor Document Vault — ${targetAdv.fullName}` : 'Advisor Document Vault'}
            subtitle="Linked directly to Advisor Portal • Verified documents lock automatically"
            onClose={() => setVaultAdvisorId(null)}
            dark={dark}
            widthClass="max-w-2xl"
          >
            {targetAdv && (
              <DocumentVaultPanel
                dark={dark}
                member={targetAdv}
                mode="admin"
                canApprove={isSuperAdmin(activeUser) || canApproveEntity(activeUser, 'advisor', 'agency')}
                scopeLabel="Advisor"
                linkedModule="advisors"
                clientLabel={targetAdv.clientName || 'Apxio Advisory'}
                onSyncDocFlag={(key, checked) => {
                  updateBundle((prev) => ({
                    ...prev,
                    advisors: prev.advisors.map((x) =>
                      x.id === targetAdv.id ? { ...x, docs: { ...x.docs, [key]: checked } } : x
                    ),
                  }));
                }}
              />
            )}
          </SlideOverDrawer>
        );
      })()}
    </div>
  );
};