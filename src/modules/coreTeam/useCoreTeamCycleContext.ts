import { useMemo } from 'react';
import type { Associate, PayrollRow } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE, getMandatoryHra } from '../../config/statutory.config';
import { computePayroll } from '../../engine/payroll.engine';
import {
  validateBankAccount,
  validateIfsc,
  validatePan,
  validateUan,
} from '../../engine/validators.engine';
import { inr } from '../../engine/formatters';
import { useInternalStaff } from '../../services/internalStaff.store';
import { useWorkspace } from '../../store/WorkspaceContext';
import {
  buildInternalEmployerClient,
  getCoreMemberInsuranceConfig,
  getCoreMemberLeavePolicy,
  resolveCoreCycleMember,
} from './coreTeamHelpers';

export interface CoreComplianceAlertRow {
  staffId: string;
  empCode: string;
  fullName: string;
  department: string;
  state: string;
  skillLevel: string;
  basic: number;
  minWage: number;
  hra: number;
  mandatoryHra: number;
  basicPctCtc: number;
  issues: Array<{ severity: 'error' | 'warning'; code: string; message: string }>;
}

export interface CoreTeamCycleContext {
  resolvedMembers: Associate[];
  payrollRows: PayrollRow[];
  payrollByStaffId: Map<string, PayrollRow>;
  fnfLwdMap: Map<string, string>;
  activeEmiByStaff: Map<string, number>;
  complianceRows: CoreComplianceAlertRow[];
  complianceSummary: { mwViolations: number; totalIssueMembers: number };
  monthlyTotals: { activeCount: number; totalGross: number; totalCtc: number; totalNet: number; totalTds: number; totalEpf: number };
}

export const useCoreTeamCycleContext = (): CoreTeamCycleContext => {
  const { activeCycle, minWagesConfig, agencyProfile } = useWorkspace();
  const {
    staff,
    memberLeavePolicies,
    memberInsuranceMap,
    hqInsurancePolicy,
    hqLeavePolicy,
    cycleOverrides,
    advances,
    dpdpConsents,
    fnfs,
  } = useInternalStaff();

  const fnfLwdMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of fnfs) m.set(f.associateId, f.lastWorkingDay);
    return m;
  }, [fnfs]);

  const activeEmiByStaff = useMemo(() => {
    const m = new Map<string, number>();
    for (const adv of advances) {
      if (adv.status !== 'Active') continue;
      if (adv.approvalStatus && adv.approvalStatus !== 'Approved') continue;
      const remaining = Math.max(0, adv.principalAmount - adv.recoveredAmount);
      const emi = Math.min(remaining, adv.monthlyEmi);
      if (emi > 0) m.set(adv.associateId, (m.get(adv.associateId) ?? 0) + emi);
    }
    return m;
  }, [advances]);

  const resolvedMembers = useMemo(() => {
    const ovForCycle = cycleOverrides[activeCycle] ?? {};
    return staff
      .filter((s) => s.status !== 'Exited')
      .map((s) => resolveCoreCycleMember(s, activeCycle, ovForCycle[s.id]));
  }, [staff, activeCycle, cycleOverrides]);

  const payrollRows: PayrollRow[] = useMemo(() => {
    return resolvedMembers.map((m) => {
      const mClient = buildInternalEmployerClient(
        agencyProfile,
        getCoreMemberInsuranceConfig(memberInsuranceMap, m, hqInsurancePolicy),
        getCoreMemberLeavePolicy(memberLeavePolicies, m.id, m.gender, hqLeavePolicy, m.state)
      );
      return computePayroll(
        m,
        activeCycle,
        fnfLwdMap.get(m.id),
        minWagesConfig.table,
        activeEmiByStaff.get(m.id) ?? 0,
        0,
        undefined,
        mClient
      );
    });
  }, [
    resolvedMembers,
    activeCycle,
    fnfLwdMap,
    minWagesConfig.table,
    activeEmiByStaff,
    agencyProfile,
    memberInsuranceMap,
    memberLeavePolicies,
    hqInsurancePolicy,
    hqLeavePolicy,
  ]);

  const payrollByStaffId = useMemo(() => {
    const map = new Map<string, PayrollRow>();
    for (const r of payrollRows) map.set(r.associateId, r);
    return map;
  }, [payrollRows]);

  const complianceRows = useMemo<CoreComplianceAlertRow[]>(() => {
    return resolvedMembers.map((m) => {
      const pr = payrollByStaffId.get(m.id);
      const stateTable = minWagesConfig.table[m.state] ?? DEFAULT_MIN_WAGES_TABLE[m.state];
      const minWage = stateTable[m.skillLevel];
      const mandatoryHra = getMandatoryHra(m.state, m.salaryStructure.basic);
      const basicPctCtc =
        pr && pr.totalEmployerCTC > 0 ? Math.round((pr.basic / pr.totalEmployerCTC) * 100) : 0;

      const issues: CoreComplianceAlertRow['issues'] = [];

      if (m.salaryStructure.basic < minWage) {
        issues.push({
          severity: 'error',
          code: 'MIN_WAGE',
          message: `Basic+DA (${inr(m.salaryStructure.basic)}) < ${m.state} ${m.skillLevel} Minimum Wage (${inr(minWage)})`,
        });
      }
      if (mandatoryHra > 0 && m.salaryStructure.hra < mandatoryHra) {
        issues.push({
          severity: 'warning',
          code: 'MANDATORY_HRA',
          message: `HRA (${inr(m.salaryStructure.hra)}) < mandatory ${m.state} 5% floor (${inr(mandatoryHra)})`,
        });
      }
      if (pr && pr.totalEmployerCTC > 0 && pr.basic < Math.floor(pr.totalEmployerCTC * 0.51)) {
        issues.push({
          severity: 'warning',
          code: 'BASIC_51_CTC',
          message: `Basic (${inr(pr.basic)}) is ${basicPctCtc}% of CTC (Policy target ≥51%)`,
        });
      }
      if (!validatePan(m.panNumber || '', 'individual').valid) {
        issues.push({
          severity: 'error',
          code: 'PAN',
          message: 'Missing or invalid Individual PAN (required for Form 16 / 24Q)',
        });
      }
      if (!validateUan((m.uanNumber || '').replace(/\D/g, '')).valid) {
        issues.push({
          severity: 'error',
          code: 'UAN',
          message: 'Missing or invalid 12-digit EPFO UAN (required for ECR v2)',
        });
      }
      if (
        !validateBankAccount((m.bankAccountNumber || '').replace(/\D/g, '')).valid ||
        !validateIfsc(m.ifscCode || '').valid
      ) {
        issues.push({
          severity: 'error',
          code: 'BANK',
          message: 'Missing valid 9–18 digit Bank A/C or 11-char IFSC',
        });
      }
      if (pr && pr.esicEmployee > 0 && (m.insuranceTags ?? []).includes('EC')) {
        issues.push({
          severity: 'warning',
          code: 'ESIC_EC_OVERLAP',
          message: 'ESIC-covered member also carries EC tag (suppressed in CTC)',
        });
      }
      if (!dpdpConsents[m.id]) {
        issues.push({
          severity: 'warning',
          code: 'DPDP',
          message: 'DPDP Act 2023 privacy consent pending acknowledgement in ESS',
        });
      }

      return {
        staffId: m.id,
        empCode: m.empCode,
        fullName: m.fullName,
        department: m.department || 'Core',
        state: m.state,
        skillLevel: m.skillLevel,
        basic: m.salaryStructure.basic,
        minWage,
        hra: m.salaryStructure.hra,
        mandatoryHra,
        basicPctCtc,
        issues,
      };
    });
  }, [resolvedMembers, payrollByStaffId, minWagesConfig.table, dpdpConsents]);

  const complianceSummary = useMemo(() => {
    const mwViolations = complianceRows.filter((r) => r.issues.some((i) => i.code === 'MIN_WAGE')).length;
    const totalIssueMembers = complianceRows.filter((r) => r.issues.length > 0).length;
    return { mwViolations, totalIssueMembers };
  }, [complianceRows]);

  const monthlyTotals = useMemo(() => {
    let totalGross = 0;
    let totalCtc = 0;
    let totalNet = 0;
    let totalTds = 0;
    let totalEpf = 0;
    for (const r of payrollRows) {
      totalGross += r.earnedGross;
      totalCtc += r.totalEmployerCTC;
      totalNet += r.netTakeHome;
      totalTds += r.tdsEstimated;
      totalEpf += r.epfEmployee + r.epfEmployer + r.edliAndAdmin;
    }
    return {
      activeCount: resolvedMembers.length,
      totalGross,
      totalCtc,
      totalNet,
      totalTds,
      totalEpf,
    };
  }, [payrollRows, resolvedMembers.length]);

  return {
    resolvedMembers,
    payrollRows,
    payrollByStaffId,
    fnfLwdMap,
    activeEmiByStaff,
    complianceRows,
    complianceSummary,
    monthlyTotals,
  };
};
