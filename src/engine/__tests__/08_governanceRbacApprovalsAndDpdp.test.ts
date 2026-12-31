import { describe, expect, it } from 'vitest';
import type { ClientAccount, PayrollRow, UserAccount } from '../../types/hrms.types';
import {
  SEED_USERS,
  USER_ROLES,
  canApproveEntity,
  canDeleteRecord,
  getPortalRoutingPolicy,
  isSuperAdmin,
} from '../../config/rbac.config';
import { SEED_ASSOCIATES, SEED_CANDIDATES } from '../../data/seed.data';
import { evaluateMakerCheckerGuard } from '../../services/unifiedApprovals.service';
import {
  createProfileChangeRequest,
  decideProfileChangeRequests,
  readProfileChangeRequests,
} from '../../services/approvals.store';
import {
  DEFAULT_VISIBLE_LETTER_KEYS,
  isLetterIssuedToAssociate,
  isLetterVisibleByDefault,
  type LetterWorkflowRecord,
} from '../../services/letterWorkflow.store';
import {
  ANONYMIZED_NAME_MARKER,
  anonymizeCandidateRecord,
  buildDataPrincipalDossier,
  computeDpdpReadinessSummary,
  findRetentionExpiredCandidates,
  isCandidateAnonymized,
  type DpdpConsentEntry,
} from '../../services/dpdpConsent.store';
import {
  buildDispatchBatch,
  buildFailedDispatchManualPackCsv,
  computeDispatchStats,
  summarizeAssociateProofs,
  type TaxProofRecord,
} from '../../services/finance.store';
import { maskBankAccount, maskMobile, maskPan, maskUan } from '../validators.engine';
import { evaluatePayComponentAmount, type PayComponentDef } from '../../services/payComponentRegistry.store';
import { resolveApprovalChain, resolveTenantManifest } from '../../services/workflowAndFlags.store';
import { emitDomainEvent, onDomainEvent, readDomainEventOutbox } from '../../services/eventBus';
import { renderMappedExport, type ExportTemplateDef } from '../../services/exportMapper.store';
import { backfillClientId, matchesClientScope } from '../../store/workspaceHelpers';
import { createImmutableAuditEntry, filterByTenantScope, stripCommercialFieldsForRole } from '../../services/tenantSecurity.service';

const makeUser = (role: UserAccount['role'], fullName = 'Test Actor'): UserAccount => ({
  ...SEED_USERS[0],
  id: `usr-${role}`,
  fullName,
  role,
});

const installMockStorage = (): void => {
  const store: Record<string, string> = {};
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => { store[k] = v; },
        removeItem: (k: string) => { delete store[k]; },
      },
      dispatchEvent: () => true,
    },
    configurable: true,
  });
};

describe('08. RBAC Governance, Maker–Checker Guard, DPDP Act 2023 & Extensibility', () => {
  it('restricts deletion to Super Admin, enforces Universal Approval Matrix & Maker–Checker separation', () => {
    for (const role of USER_ROLES) {
      const u = makeUser(role);
      expect(isSuperAdmin(u)).toBe(role === 'Super Admin');
      expect(canDeleteRecord(u)).toBe(role === 'Super Admin');
    }

    const sa = makeUser('Super Admin', 'Smith Dhavan');
    const hrHead = makeUser('HR Head', 'Pooja Gupta');
    const hrOps = makeUser('HR Ops', 'Priya Nair');

    for (const domain of ['coreTeam', 'client', 'associate', 'advisor', 'masterRules'] as const) {
      expect(canApproveEntity(sa, domain, 'agency')).toBe(true);
      expect(canApproveEntity(hrHead, domain, 'agency')).toBe(true);
      expect(canApproveEntity(hrOps, domain, 'agency')).toBe(false);
    }
    expect(canApproveEntity(hrOps, 'associate', 'client')).toBe(true);
    expect(canApproveEntity(hrOps, 'coreTeam', 'client')).toBe(false);

    // Maker–Checker self-approval guard
    const hrSelf = evaluateMakerCheckerGuard({ actor: hrHead, requesterName: 'Pooja Gupta', decision: 'Approved' });
    expect(hrSelf.allowed).toBe(false);
    expect(hrSelf.isSelfApproval).toBe(true);

    const saSelf = evaluateMakerCheckerGuard({ actor: sa, requesterName: 'Smith Dhavan', decision: 'Approved' });
    expect(saSelf.allowed).toBe(true);
    expect(saSelf.requiresSuperAdminOverride).toBe(true);

    expect(getPortalRoutingPolicy('coreTeam').assignedToRole).toBe('HR Head');
    expect(getPortalRoutingPolicy('advisor', true).linkedModule).toBe('advisors');
  });

  it('persists Profile Change Requests and gates on-request HR letter visibility', () => {
    installMockStorage();
    const r1 = createProfileChangeRequest({
      entityType: 'associate', entityId: 'asc-1', empCode: '1000001', entityName: 'Rohan',
      clientId: 'cli-1', clientName: 'HDFC', assignedToRole: 'HR Ops', field: 'bankAccount',
      oldValue: '1234', newValue: '50100284719284', newIfsc: 'HDFC0000240', reason: 'Bank change',
    });
    expect(readProfileChangeRequests()).toHaveLength(1);
    expect(decideProfileChangeRequests([r1.id], 'Approved', 'Smith Dhavan')[0].status).toBe('Approved');

    expect(Array.from(DEFAULT_VISIBLE_LETTER_KEYS)).toEqual([]);
    expect(isLetterVisibleByDefault('offer')).toBe(false);
    const issued: LetterWorkflowRecord[] = [
      { id: 'l1', associateId: 'asc-1', empCodeOrRef: '1000001', associateName: 'User', clientId: 'c1', clientName: 'C1', letterKey: 'offer', letterTitle: 'Offer', version: 1, status: 'Issued', history: [] },
    ];
    expect(isLetterIssuedToAssociate('asc-1', 'offer', issued)).toBe(true);
    expect(isLetterIssuedToAssociate('asc-1', 'relieving', issued)).toBe(false);
  });

  it('enforces DPDP Act 2023 PII masking, candidate anonymization, data dossier & dispatch queue', () => {
    expect(maskPan('ABCPE1234F')).toBe('XXXXXX234F');
    expect(maskUan('101482910384')).toBe('XXXXXXXX0384');
    expect(maskMobile('9876543210')).toBe('XXXXXX3210');
    expect(maskBankAccount('50100284719284')).toBe('XXXXXXXXXX9284');

    const oldDropped = { ...SEED_CANDIDATES[0], id: 'cand-old', stage: 'Dropped' as const, createdAt: '2026-08-01' };
    const expired = findRetentionExpiredCandidates([oldDropped], 90, '2026-12-25');
    expect(expired).toHaveLength(1);
    const scrubbed = anonymizeCandidateRecord(oldDropped, '2026-12-25');
    expect(scrubbed.fullName).toBe(ANONYMIZED_NAME_MARKER);
    expect(isCandidateAnonymized(scrubbed)).toBe(true);

    const consents: DpdpConsentEntry[] = [
      { id: 'c1', subjectType: 'associate', subjectId: SEED_ASSOCIATES[0].id, subjectRef: SEED_ASSOCIATES[0].empCode, subjectName: SEED_ASSOCIATES[0].fullName, purpose: 'employment_payroll', status: 'Granted', version: 'v1.0', source: 'ESS', updatedAtIso: '2026-12-25T00:00:00Z' },
    ];
    expect(computeDpdpReadinessSummary({ associates: SEED_ASSOCIATES, candidates: [scrubbed], consents, retentionDays: 90, todayIso: '2026-12-25' }).alreadyAnonymizedCount).toBe(1);
    expect(JSON.parse(buildDataPrincipalDossier(SEED_ASSOCIATES[0], consents, '2026-12-25T00:00:00Z').content).consentHistory).toHaveLength(1);

    const batch = buildDispatchBatch({
      associates: [{ ...SEED_ASSOCIATES[3], email: 'ok@apxio.in' }, { ...SEED_ASSOCIATES[4], id: 'no-mail', email: '' }],
      docKind: 'Payslip', docTitle: 'Payslip Dec 2026', cycle: 'Dec 2026', channel: 'Email', simulateSend: true, nowIso: '2026-12-25T00:00:00Z',
    });
    expect(computeDispatchStats(batch)).toEqual({ total: 2, sent: 1, failed: 1, queued: 0 });
    expect(buildFailedDispatchManualPackCsv(batch).rowCount).toBe(1);

    const proofs: TaxProofRecord[] = [
      { id: '1', associateId: 'a1', empCode: '101', associateName: 'A', fyLabel: 'FY 2026-27', category: '80C', description: 'PPF', declaredAmount: 100_000, uploadedAt: '2026-12-20', status: 'Verified' },
    ];
    expect(summarizeAssociateProofs(proofs, 'a1').verified80C).toBe(100_000);
  });

  it('supports Dynamic Pay Components, Approval Chains, Tenant Security, Event Bus & Mapped Exports', () => {
    const def: PayComponentDef = {
      id: 'pc-1', code: 'SHIFT', label: 'Shift', kind: 'Earning', calcMode: 'PER_DAY', defaultValue: 300,
      capAmount: 4_000, isCodeWage: false, pfApplicable: false, esicApplicable: true, ptApplicable: true,
      tdsTaxable: true, proratable: false, billableToClient: true, active: true,
    };
    expect(evaluatePayComponentAmount(def, { basic: 20_000, monthlyGross: 40_000, payableDays: 20, totalDays: 30 })).toBe(4_000);
    expect(resolveApprovalChain('expense_claim', undefined, 10_000)).toHaveLength(2);
    expect(resolveTenantManifest('unknown').portalTabs.showAdvisorsTab).toBe(true);

    const clients = [{ id: 'cli-1', name: 'Apex' }] as ClientAccount[];
    const backfilled = backfillClientId([{ clientName: 'Apex' }], clients);
    expect(matchesClientScope(backfilled[0], clients[0])).toBe(true);

    const masked = stripCommercialFieldsForRole({ billAmount: 50_000, grossMarginAmount: 8_000, grossMarginPercent: 16 } as PayrollRow, { viewCommercialMargins: false });
    expect(masked.billAmount).toBe(0);
    expect(filterByTenantScope([{ clientId: 'cli-1', recruiterName: 'A' }, { clientId: 'cli-2', recruiterName: 'B' }], { dataScope: 'clients', assignedClientIds: ['cli-1'], fullName: 'A' })).toHaveLength(1);
    expect(Object.isFrozen(createImmutableAuditEntry({ actor: 'Sys', action: 'Test', cycle: 'Dec 2026' }))).toBe(true);

    let fired = 0;
    const unsub = onDomainEvent('payroll.locked', () => { fired += 1; });
    emitDomainEvent({ type: 'payroll.locked', actor: 'Admin', payload: { cycle: 'Dec 2026' } });
    unsub();
    expect(fired).toBe(1);
    expect(readDomainEventOutbox().length).toBeGreaterThanOrEqual(1);

    const tpl: ExportTemplateDef = { id: 't1', name: 'Bank', kind: 'BANK_NEFT', delimiter: ',', includeHeader: true, columns: [{ header: 'Code', sourceField: 'empCode' }, { header: 'Name', sourceField: 'fullName', format: 'uppercase' }] };
    expect(renderMappedExport(tpl, [{ empCode: '101', fullName: 'riya' }])).toBe('Code,Name\r\n101,RIYA');
  });
});