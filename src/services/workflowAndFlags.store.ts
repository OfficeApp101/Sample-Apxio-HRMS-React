// ============================================================================
// Apxio HRMS — Declarative Workflow Engine & Tenant Feature Flag Manifest (Step 3)
// Configures multi-level approval chains (L1 -> L2 -> Finance), SLA hours,
// amount thresholds, and per-client enabled modules / white-label flags.
// Persisted via `storageRepo` under `apxio_workflows_and_flags_v1`.
// ============================================================================

import { useEffect, useState } from 'react';
import type { NavSection, UserRole } from '../types/hrms.types';
import type { ApprovalDomain } from './unifiedApprovals.service';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const WORKFLOW_AND_FLAGS_KEY = 'apxio_workflows_and_flags_v1';

export interface WorkflowStepDef {
  stepOrder: number;
  approverRole: UserRole | 'Client SPOC' | 'Reporting Manager';
  slaHours: number;
  autoEscalateToRole?: UserRole;
  /** Optional threshold: step activates only when claim/revision amount >= minAmountInr */
  minAmountInr?: number;
}

export interface WorkflowPolicyDef {
  id: string;
  domain: ApprovalDomain;
  /** 'GLOBAL' or specific clientId override */
  clientScope: 'GLOBAL' | string;
  maxRevisionsAllowed: number;
  steps: WorkflowStepDef[];
  enabled: boolean;
}

export interface TenantFeatureManifest {
  /** 'GLOBAL' or specific clientId */
  scopeId: string;
  enabledModules: Partial<Record<NavSection, boolean>>;
  portalTabs: {
    showAdvisorsTab: boolean;
    showReimbursementsTab: boolean;
    showHiringTab: boolean;
    showComplianceVault: boolean;
    enableSelfServiceResignation: boolean;
    enableTaxProofUpload: boolean;
  };
  branding?: {
    primaryHex?: string;
    logoUrl?: string;
    supportEmail?: string;
  };
}

export interface WorkflowAndFlagsBundle {
  workflows: WorkflowPolicyDef[];
  manifests: Record<string, TenantFeatureManifest>;
}

export const DEFAULT_WORKFLOW_POLICIES: WorkflowPolicyDef[] = [
  {
    id: 'wf-leave-default',
    domain: 'leave',
    clientScope: 'GLOBAL',
    maxRevisionsAllowed: 1,
    enabled: true,
    steps: [
      { stepOrder: 1, approverRole: 'Client SPOC', slaHours: 48, autoEscalateToRole: 'HR Ops' },
    ],
  },
  {
    id: 'wf-claim-default',
    domain: 'expense_claim',
    clientScope: 'GLOBAL',
    maxRevisionsAllowed: 1,
    enabled: true,
    steps: [
      { stepOrder: 1, approverRole: 'Client SPOC', slaHours: 48, autoEscalateToRole: 'HR Ops' },
      { stepOrder: 2, approverRole: 'Finance Checker', slaHours: 24, minAmountInr: 5_000 },
    ],
  },
  {
    id: 'wf-salrev-default',
    domain: 'salary_revision',
    clientScope: 'GLOBAL',
    maxRevisionsAllowed: 0,
    enabled: true,
    steps: [
      { stepOrder: 1, approverRole: 'Client SPOC', slaHours: 72, autoEscalateToRole: 'HR Head' },
    ],
  },
  {
    id: 'wf-proforma-default',
    domain: 'proforma_invoice',
    clientScope: 'GLOBAL',
    maxRevisionsAllowed: 0,
    enabled: true,
    steps: [
      { stepOrder: 1, approverRole: 'Client SPOC', slaHours: 72, autoEscalateToRole: 'Finance Checker' },
    ],
  },
];

export const DEFAULT_GLOBAL_MANIFEST: TenantFeatureManifest = {
  scopeId: 'GLOBAL',
  enabledModules: {},
  portalTabs: {
    showAdvisorsTab: true,
    showReimbursementsTab: true,
    showHiringTab: true,
    showComplianceVault: true,
    enableSelfServiceResignation: true,
    enableTaxProofUpload: true,
  },
};

export const readWorkflowAndFlags = (): WorkflowAndFlagsBundle => {
  const saved = storageRepo.getJson<Partial<WorkflowAndFlagsBundle> | null>(
    WORKFLOW_AND_FLAGS_KEY,
    null
  );
  return {
    workflows:
      Array.isArray(saved?.workflows) && saved!.workflows.length > 0
        ? saved!.workflows
        : DEFAULT_WORKFLOW_POLICIES,
    manifests:
      saved?.manifests && typeof saved.manifests === 'object'
        ? saved.manifests
        : { GLOBAL: DEFAULT_GLOBAL_MANIFEST },
  };
};

export const writeWorkflowAndFlags = (bundle: WorkflowAndFlagsBundle): void => {
  storageRepo.setJson(WORKFLOW_AND_FLAGS_KEY, bundle);
  notifyAuxStoreChanged(WORKFLOW_AND_FLAGS_KEY);
};

/** Resolves the effective approval steps for a domain + optional client + amount */
export const resolveApprovalChain = (
  domain: ApprovalDomain,
  clientId?: string,
  amountInr = 0
): WorkflowStepDef[] => {
  const { workflows } = readWorkflowAndFlags();
  const policy =
    (clientId
      ? workflows.find((w) => w.enabled && w.domain === domain && w.clientScope === clientId)
      : undefined) ??
    workflows.find((w) => w.enabled && w.domain === domain && w.clientScope === 'GLOBAL');
  if (!policy) return [];
  return policy.steps
    .filter((s) => s.minAmountInr === undefined || amountInr >= s.minAmountInr)
    .sort((a, b) => a.stepOrder - b.stepOrder);
};

/** Resolves merged feature flags for a client (Client override on top of GLOBAL manifest) */
export const resolveTenantManifest = (clientId?: string): TenantFeatureManifest => {
  const { manifests } = readWorkflowAndFlags();
  const globalM = manifests.GLOBAL ?? DEFAULT_GLOBAL_MANIFEST;
  const clientM = clientId ? manifests[clientId] : undefined;
  if (!clientM) return globalM;
  return {
    scopeId: clientId!,
    enabledModules: { ...globalM.enabledModules, ...clientM.enabledModules },
    portalTabs: { ...globalM.portalTabs, ...clientM.portalTabs },
    branding: { ...globalM.branding, ...clientM.branding },
  };
};

export const useWorkflowAndFlags = () => {
  const [bundle, setBundle] = useState<WorkflowAndFlagsBundle>(readWorkflowAndFlags);

  useEffect(() => {
    const sync = (): void => setBundle(readWorkflowAndFlags());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateBundle = (updater: (prev: WorkflowAndFlagsBundle) => WorkflowAndFlagsBundle): void => {
    const next = updater(readWorkflowAndFlags());
    setBundle(next);
    writeWorkflowAndFlags(next);
  };

  return {
    workflows: bundle.workflows,
    manifests: bundle.manifests,
    updateBundle,
    resolveApprovalChain,
    resolveTenantManifest,
  };
};
