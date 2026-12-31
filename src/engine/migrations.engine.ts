// ============================================================================
// Apxio HRMS — Forward-Only Workspace Schema Migrations (Migration-Fear Proof)
// Safely upgrades any v1–v5 local or JSON backup snapshot to the latest schema
// without ever losing existing clients, associates, payrolls, or custom edits.
// ============================================================================

import type { WorkspaceSnapshot } from '../types/hrms.types';
import {
  AGENCY_PROFILE,
  DEFAULT_MIN_WAGES_CONFIG,
  DEFAULT_MIN_WAGES_TABLE,
  createDefaultAgencyOffice,
} from '../config/statutory.config';
import { DEFAULT_LETTER_TEMPLATES } from '../config/documents.config';

export const CURRENT_SCHEMA_VERSION = 8;

export const migrateWorkspaceSnapshot = (
  raw: unknown
): Partial<WorkspaceSnapshot> | null => {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<WorkspaceSnapshot>;

  if (!Array.isArray(parsed.clients) || !Array.isArray(parsed.associates)) {
    return null;
  }

  // Merge 36-state Minimum Wages table safely so newly added states never go undefined
  const migratedMinWages = parsed.minWagesConfig
    ? {
        ...DEFAULT_MIN_WAGES_CONFIG,
        ...parsed.minWagesConfig,
        table: {
          ...DEFAULT_MIN_WAGES_TABLE,
          ...(parsed.minWagesConfig.table ?? {}),
        },
      }
    : DEFAULT_MIN_WAGES_CONFIG;

  // Merge Agency / Brand Profile safely (upgrades old ApexWork default to Apxio while preserving custom edits)
  const storedAgency = parsed.agencyProfile;
  const isLegacyDefaultName =
    !storedAgency ||
    storedAgency.legalName === 'ApexWork Staffing Solutions Pvt. Ltd.' ||
    storedAgency.legalName === 'ApexWork Workforce Solutions Pvt. Ltd.';

  const migratedAgencyProfile = isLegacyDefaultName
    ? {
        ...AGENCY_PROFILE,
        ...(storedAgency ?? {}),
        legalName: AGENCY_PROFILE.legalName,
        tradeName: AGENCY_PROFILE.tradeName,
        hrEmail: storedAgency?.hrEmail === 'hr@apexwork.in' ? AGENCY_PROFILE.hrEmail : storedAgency?.hrEmail ?? AGENCY_PROFILE.hrEmail,
      }
    : {
        ...AGENCY_PROFILE,
        ...storedAgency,
      };

  const migratedOffices =
    Array.isArray(parsed.agencyOffices) && parsed.agencyOffices.length > 0
      ? parsed.agencyOffices
      : [createDefaultAgencyOffice(migratedAgencyProfile)];

  return {
    ...parsed,
    version: CURRENT_SCHEMA_VERSION,
    minWagesConfig: migratedMinWages,
    agencyProfile: migratedAgencyProfile,
    agencyOffices: migratedOffices,
    letterTemplates: {
      ...DEFAULT_LETTER_TEMPLATES,
      ...(parsed.letterTemplates ?? {}),
    },
    advances: Array.isArray(parsed.advances) ? parsed.advances : [],
  };
};