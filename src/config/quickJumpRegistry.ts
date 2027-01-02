import type { NavSection } from '../types/hrms.types';

export interface QuickJumpEntry {
  id: string;
  label: string;
  category: 'Compliance' | 'Payroll & F&F' | 'Billing & GST' | 'Workforce' | 'Admin & Privacy';
  nav: NavSection;
  subTab?: string;
  keywords: string[];
}

export const QUICK_JUMP_REGISTRY: readonly QuickJumpEntry[] = [
  {
    id: 'qj-radar',
    label: 'Live Compliance Radar & Gazette Impact',
    category: 'Compliance',
    nav: 'compliance',
    subTab: 'radar',
    keywords: ['radar', 'gazette', 'variance', 'challan', 'active states'],
  },
  {
    id: 'qj-dpdp',
    label: 'DPDP Consent & 72h Breach Console',
    category: 'Admin & Privacy',
    nav: 'compliance',
    subTab: 'dpdp',
    keywords: ['dpdp', 'privacy', 'breach', '72h', 'nominee', 'consent', 'grievance'],
  },
  {
    id: 'qj-registers',
    label: '2026 Registers & Form Templates',
    category: 'Compliance',
    nav: 'compliance',
    subTab: 'exports',
    keywords: ['form xx', 'form xxiii', 'rule 53', 'audit pack', 'registers', 'templates'],
  },
  {
    id: 'qj-wages',
    label: 'Minimum Wages, VDA & Auto-Fix',
    category: 'Compliance',
    nav: 'compliance',
    subTab: 'wages',
    keywords: ['min wage', 'vda', 'hra', 'maharashtra', 'west bengal'],
  },
  {
    id: 'qj-rcm-ims',
    label: 'GST IMS & RCMDOM / RCMIMP v1.2 Builder',
    category: 'Billing & GST',
    nav: 'billing',
    keywords: ['gst', 'ims', 'rcm', 'rcmdom', 'rcmimp', 'irn', 'invoice', '131', '168'],
  },
  {
    id: 'qj-payroll',
    label: 'Payroll Engine & Pre-Payroll Gate',
    category: 'Payroll & F&F',
    nav: 'payroll',
    keywords: ['payroll', 'ecr', 'neft', '50% cap', 'bank cooldown', 'payslip'],
  },
  {
    id: 'qj-fnf',
    label: 'Full & Final Settlement (Gross Actual-Days Notice)',
    category: 'Payroll & F&F',
    nav: 'fnf',
    keywords: ['fnf', 'exit', 'gratuity', 'notice', 'noc', '2-day'],
  },
  {
    id: 'qj-advisors',
    label: 'Advisors, <60s Onboarding & Locked Document Vault',
    category: 'Workforce',
    nav: 'advisors',
    keywords: ['advisor', 'consultant', '194j', 'ldc', 'vault', 'retainer'],
  },
  {
    id: 'qj-auditors',
    label: 'Users, 2-Role Access & Time-Boxed CA/Legal Auditors',
    category: 'Admin & Privacy',
    nav: 'users',
    keywords: ['users', 'rbac', 'auditor', 'expiry', 'super admin'],
  },
  {
    id: 'qj-rules',
    label: 'Master Rules & API Connectors',
    category: 'Admin & Privacy',
    nav: 'integrations',
    keywords: ['master rules', 'formula', 'webhooks', 'api', 'offices'],
  },
];
