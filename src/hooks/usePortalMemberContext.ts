import { useMemo } from 'react';
import type { Associate } from '../types/hrms.types';
import type { UnifiedPortalCapabilityConfig } from '../types/contracts.types';
import {
  isAssociatePayslipPublished,
  isCorePayslipPublished,
  usePayslipPublishStore,
} from '../services/payslipPublish.store';
import { isClientCycleLocked } from '../services/auxiliaryStore';
import { useWorkspace } from '../store/WorkspaceContext';

export const ASSOCIATE_PORTAL_CAPABILITIES: UnifiedPortalCapabilityConfig = {
  portalType: 'associate',
  displayLabel: 'Associate Self-Service (ESS)',
  idSeriesPrefix: '1000001+',
  approverLabel: 'Client SPOC / HR Ops',
  supportsClientHolidays: true,
  supportsClientBillableClaims: true,
  supportsDigitalIdCard: true,
  supportsExitResignation: true,
  supportsTaxProofUpload: true,
  supportsProfileChangeRequests: true,
};

export const CORE_TEAM_PORTAL_CAPABILITIES: UnifiedPortalCapabilityConfig = {
  portalType: 'coreTeam',
  displayLabel: 'Core Team Self-Service (ESS)',
  idSeriesPrefix: 'APX101+',
  approverLabel: 'HR Head / Super Admin',
  supportsClientHolidays: false,
  supportsClientBillableClaims: false,
  supportsDigitalIdCard: true,
  supportsExitResignation: true,
  supportsTaxProofUpload: true,
  supportsProfileChangeRequests: true,
};

export const usePortalMemberContext = (params: {
  portalType: 'associate' | 'coreTeam';
  member: Associate | null;
  isCoreCycleLocked?: boolean;
}) => {
  const { activeCycle, isCycleLocked } = useWorkspace();
  const { publishState } = usePayslipPublishStore();

  const capabilities =
    params.portalType === 'coreTeam'
      ? CORE_TEAM_PORTAL_CAPABILITIES
      : ASSOCIATE_PORTAL_CAPABILITIES;

  const isPayslipPublished = useMemo(() => {
    if (!params.member) return false;
    if (params.portalType === 'coreTeam') {
      return isCorePayslipPublished({
        cycle: activeCycle,
        isCoreLocked: Boolean(params.isCoreCycleLocked),
        state: publishState,
      });
    }
    const cliLocked = isClientCycleLocked(activeCycle, params.member.clientId);
    return isAssociatePayslipPublished({
      cycle: activeCycle,
      clientId: params.member.clientId,
      isGlobalCycleLocked: isCycleLocked,
      isClientLocked: cliLocked,
      state: publishState,
    });
  }, [params.member, params.portalType, params.isCoreCycleLocked, activeCycle, isCycleLocked, publishState]);

  return {
    capabilities,
    activeCycle,
    isPayslipPublished,
  };
};