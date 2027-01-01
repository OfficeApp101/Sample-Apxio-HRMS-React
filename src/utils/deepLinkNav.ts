// ============================================================================
// Apxio HRMS — One-Shot Deep-Link Sub-Tab Navigation Bus
// Allows any interactive landing tile or shortcut across Agency Ops & Portals
// to jump directly to a specific module + exact sub-tab (e.g. compliance -> insurance,
// associates -> prejoining / salaries / extensions, fnf -> track1 / resignations).
// ============================================================================

import type { NavSection } from '../types/hrms.types';

let pendingDeepLink: { section: NavSection; subTab: string } | null = null;

export const setDeepLinkSubTab = (section: NavSection, subTab?: string): void => {
  pendingDeepLink = subTab ? { section, subTab } : null;
};

export const consumeDeepLinkSubTab = (section: NavSection): string | null => {
  if (pendingDeepLink && pendingDeepLink.section === section) {
    const val = pendingDeepLink.subTab;
    pendingDeepLink = null;
    return val;
  }
  return null;
};
