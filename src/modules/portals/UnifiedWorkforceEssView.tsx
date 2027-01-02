import React, { Suspense, lazy } from 'react';
import { getEssTabsForMemberType, type UnifiedMemberType } from '../../config/workforceEssNav.config';

const AssociateEssView = lazy(() =>
  import('./AssociateEssView').then((m) => ({ default: m.AssociateEssView }))
);
const CoreTeamEssView = lazy(() =>
  import('./CoreTeamEssView').then((m) => ({ default: m.CoreTeamEssView }))
);
const AdvisorPortalView = lazy(() =>
  import('./AdvisorPortalView').then((m) => ({ default: m.AdvisorPortalView }))
);

export interface MemberPolicyProfile {
  memberType: UnifiedMemberType;
  isPayrollStatutory: boolean;
  isClientBillable: boolean;
  allowsExpensePassThrough: boolean;
  defaultTdsSection: '192' | '194J';
  tabCount: number;
}

export const resolveMemberPolicyProfile = (memberType: UnifiedMemberType): MemberPolicyProfile => {
  const tabs = getEssTabsForMemberType(memberType);
  if (memberType === 'advisor') {
    return {
      memberType,
      isPayrollStatutory: false,
      isClientBillable: false,
      allowsExpensePassThrough: false,
      defaultTdsSection: '194J',
      tabCount: tabs.length,
    };
  }
  if (memberType === 'core_team') {
    return {
      memberType,
      isPayrollStatutory: true,
      isClientBillable: false,
      allowsExpensePassThrough: false,
      defaultTdsSection: '192',
      tabCount: tabs.length,
    };
  }
  return {
    memberType: 'associate',
    isPayrollStatutory: true,
    isClientBillable: true,
    allowsExpensePassThrough: true,
    defaultTdsSection: '192',
    tabCount: tabs.length,
  };
};

export interface UnifiedWorkforceEssViewProps {
  dark: boolean;
  memberType: UnifiedMemberType;
}

/**
 * Single canonical Workforce Self-Service entry point backed by CTI `memberType`.
 * Drop-in wrapper allowing `App.tsx` to route all 3 self-service populations
 * through one unified portal shell without breaking deep module code-splitting.
 */
export const UnifiedWorkforceEssView: React.FC<UnifiedWorkforceEssViewProps> = ({
  dark,
  memberType,
}) => {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs font-semibold text-slate-400">
          Loading Workforce Self-Service...
        </div>
      }
    >
      {memberType === 'associate' ? (
        <AssociateEssView dark={dark} />
      ) : memberType === 'core_team' ? (
        <CoreTeamEssView dark={dark} />
      ) : (
        <AdvisorPortalView dark={dark} />
      )}
    </Suspense>
  );
};
