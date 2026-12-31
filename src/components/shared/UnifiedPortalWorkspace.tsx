import React from 'react';
import type { Associate, DocChecklist } from '../../types/hrms.types';
import { usePortalMemberContext } from '../../hooks/usePortalMemberContext';
import { DocumentVaultPanel } from './DocumentVaultPanel';
import { PortalProfileChangePanel } from './PortalProfileChangePanel';
import { PortalTicketsPanel } from './PortalTicketsPanel';

export interface UnifiedPortalWorkspaceProps {
  dark: boolean;
  portalType: 'associate' | 'coreTeam';
  member: Associate;
  activeSection: 'vault' | 'profile_change' | 'tickets';
  onSyncDocFlag: (key: keyof DocChecklist, checked: boolean) => void;
  onGoToVault?: () => void;
  ticketCategories?: string[];
}

/**
 * Parameterized shared self-service workspace used by both Associate ESS
 * and Core Team ESS to guarantee 100% behavioral parity across Document Vault,
 * Profile/Bank Change Requests, and Helpdesk Tickets.
 */
export const UnifiedPortalWorkspace: React.FC<UnifiedPortalWorkspaceProps> = ({
  dark,
  portalType,
  member,
  activeSection,
  onSyncDocFlag,
  onGoToVault,
  ticketCategories,
}) => {
  const { capabilities } = usePortalMemberContext({ portalType, member });

  if (activeSection === 'vault') {
    return (
      <DocumentVaultPanel
        dark={dark}
        member={member}
        mode="ess"
        scopeLabel={portalType === 'coreTeam' ? 'Core Team' : 'Associate'}
        linkedModule={portalType === 'coreTeam' ? 'coreTeam' : 'associates'}
        clientLabel={portalType === 'coreTeam' ? 'Apxio Internal' : member.clientName}
        onSyncDocFlag={onSyncDocFlag}
      />
    );
  }

  if (activeSection === 'profile_change') {
    return (
      <PortalProfileChangePanel
        dark={dark}
        entityType={capabilities.portalType}
        member={member}
        onGoToVault={onGoToVault}
      />
    );
  }

  return (
    <PortalTicketsPanel
      dark={dark}
      entityType={capabilities.portalType}
      member={member}
      categories={ticketCategories}
    />
  );
};