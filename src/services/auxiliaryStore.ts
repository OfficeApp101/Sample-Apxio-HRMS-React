// ============================================================================
// Apxio HRMS — Unified Auxiliary LocalStorage Registry & Cross-Tab Event Bus
// Ensures 100% lossless JSON Backup/Restore & instant live TDS / Portal sync
// ============================================================================

import type { TaxDeclaration } from '../types/hrms.types';
import {
  getLockedClientIdsAdapter,
  isClientCycleLockedAdapter,
} from './clientCycleLocks.adapter';
import { storageRepo } from './storageRepository';

export const AUX_UPDATED_EVENT = 'apxio:aux-store-updated';
export const LAST_BACKUP_KEY = 'apxio_last_backup_at_v1';

/**
 * Complete list of auxiliary storage keys bundled into every JSON Backup
 * & Migration Vault snapshot.
 */
export const AUXILIARY_STORAGE_KEYS = [
  'apxio_client_cycle_locks_v1',
  'apxio_posted_emi_keys_v1',
  'apxio_challan_proof_vault_v1',
  'apxio_zone_wage_multipliers_v1',
  'apxio_tax_declarations_v1',
  'apxio_ats_requisitions_v1',
  'apxio_api_connectors_v1',
  'apxio_bank_reverse_feed_v1',
  'apxio_leave_requests_v1',
  'apxio_netpay_sheets_v1',
  'apxio_maternity_cases_v1',
  'apxio_asset_register_v1',
  'apxio_rate_cards_v1',
  'apxio_credit_limits_v1',
  'apxio_clickwrap_esign_v1',
  'apxio_letter_workflow_v1',
  'apxio_resignations_v1',
  'apxio_daily_attendance_v1',
  'apxio_attendance_regs_v1',
  'apxio_holiday_config_v1',
  'apxio_replacements_v1',
  'apxio_incentives_v1',
  'apxio_absconding_notices_v1',
  'apxio_compliance_expiries_v1',
  'apxio_naps_dbt_v1',
  'apxio_tax_proof_meta_v1',
  'apxio_dpdp_consent_v1',
  'apxio_dispatch_queue_v1',
  'apxio_client_holidays_v1',
  'apxio_name_approvals_v1',
  'apxio_clra_licences_v1',
  'apxio_bank_utr_stamps_v1',
  'apxio_salary_rev_approvals_v1',
  'apxio_tpa_deletions_done_v1',
  'apxio_vault_rejections_v1',
  'apxio_custom_letter_templates_v1',
  'apxio_internal_staff_v1',
  'apxio_consultants_v1',
  'apxio_master_rules_v1',
  'apxio_profile_change_requests_v1',
  'apxio_advisor_signed_agreements_v1',
  'apxio_payslip_published_v1',
  'apxio_payslip_publish_policy_v1',
  'apxio_tax_regime_locks_v1',
  'apxio_pay_components_v1',
  'apxio_workflows_and_flags_v1',
  'apxio_domain_event_outbox_v1',
  'apxio_export_templates_v1',
] as const;

/** Keys cleared during "Start Fresh" (keeps API connectors, rules & zone multipliers intact) */
const TRANSACTIONAL_AUX_KEYS = [
  'apxio_client_cycle_locks_v1',
  'apxio_posted_emi_keys_v1',
  'apxio_challan_proof_vault_v1',
  'apxio_tax_declarations_v1',
  'apxio_ats_requisitions_v1',
  'apxio_bank_reverse_feed_v1',
  'apxio_leave_requests_v1',
  'apxio_netpay_sheets_v1',
  'apxio_maternity_cases_v1',
  'apxio_asset_register_v1',
  'apxio_rate_cards_v1',
  'apxio_credit_limits_v1',
  'apxio_clickwrap_esign_v1',
  'apxio_letter_workflow_v1',
  'apxio_resignations_v1',
  'apxio_daily_attendance_v1',
  'apxio_attendance_regs_v1',
  'apxio_replacements_v1',
  'apxio_incentives_v1',
  'apxio_absconding_notices_v1',
  'apxio_compliance_expiries_v1',
  'apxio_naps_dbt_v1',
  'apxio_tax_proof_meta_v1',
  'apxio_dpdp_consent_v1',
  'apxio_dispatch_queue_v1',
  'apxio_client_holidays_v1',
  'apxio_name_approvals_v1',
  'apxio_clra_licences_v1',
  'apxio_bank_utr_stamps_v1',
  'apxio_salary_rev_approvals_v1',
  'apxio_tpa_deletions_done_v1',
  'apxio_vault_rejections_v1',
  'apxio_custom_letter_templates_v1',
  'apxio_internal_staff_v1',
  'apxio_consultants_v1',
  'apxio_profile_change_requests_v1',
  'apxio_advisor_signed_agreements_v1',
  'apxio_payslip_published_v1',
  'apxio_payslip_publish_policy_v1',
  'apxio_tax_regime_locks_v1',
  'apxio_domain_event_outbox_v1',
] as const;

/** Dispatches a lightweight event so Payroll & Portals re-sync immediately */
export const notifyAuxStoreChanged = (key?: string): void => {
  try {
    window.dispatchEvent(new CustomEvent(AUX_UPDATED_EVENT, { detail: { key } }));
  } catch {
    // Ignore in non-browser environments
  }
};

/** Reads all populated auxiliary stores for lossless JSON Backup / Migration Vault */
export const readAuxiliaryStores = (): Record<string, unknown> => {
  const bundle: Record<string, unknown> = {};
  AUXILIARY_STORAGE_KEYS.forEach((key) => {
    const raw = storageRepo.getItem(key);
    if (raw !== null) {
      try {
        bundle[key] = JSON.parse(raw);
      } catch {
        // Skip malformed entry
      }
    }
  });
  return bundle;
};

/** Restores all auxiliary stores from a JSON Backup snapshot */
export const writeAuxiliaryStores = (bundle?: Record<string, unknown>): void => {
  if (!bundle || typeof bundle !== 'object') return;
  const knownKeys = new Set<string>(AUXILIARY_STORAGE_KEYS);
  Object.entries(bundle).forEach(([key, val]) => {
    if (val === undefined || val === null) return;
    if (!knownKeys.has(key) && !key.startsWith('apxio_')) return;
    if (typeof val === 'string') {
      storageRepo.setItem(key, val);
    } else {
      storageRepo.setJson(key, val);
    }
  });
  notifyAuxStoreChanged('restore');
};

/** Clears transactional auxiliary stores on Clean Slate / Demo Reset */
export const clearAuxiliaryStores = (includeConfig = false): void => {
  const targets = includeConfig ? AUXILIARY_STORAGE_KEYS : TRANSACTIONAL_AUX_KEYS;
  targets.forEach((key) => {
    storageRepo.removeItem(key);
  });
  notifyAuxStoreChanged('clear');
};

export const readLastBackupIso = (): string | null => storageRepo.getItem(LAST_BACKUP_KEY);

export const writeLastBackupIso = (isoDate: string): void => {
  storageRepo.setItem(LAST_BACKUP_KEY, isoDate);
  notifyAuxStoreChanged(LAST_BACKUP_KEY);
};

export const readTaxDeclarations = (): Record<string, TaxDeclaration> => {
  const parsed = storageRepo.getJson<Record<string, TaxDeclaration>>('apxio_tax_declarations_v1', {});
  return parsed && typeof parsed === 'object' ? parsed : {};
};

/** Single source of truth for checking whether a specific client's payroll is locked in `cycle` */
export const isClientCycleLocked = (cycle: string, clientId?: string): boolean =>
  isClientCycleLockedAdapter(cycle, clientId);

/** Returns the set of client IDs locked in `cycle` from `apxio_client_cycle_locks_v1` */
export const getLockedClientIdsForCycle = (cycle: string): Set<string> =>
  getLockedClientIdsAdapter(cycle);
