import { describe, expect, it } from 'vitest';
import { SEED_ASSOCIATES, SEED_CANDIDATES, SEED_CLIENTS, SEED_FNF, SEED_INVOICES, SEED_NOTES } from '../../data/seed.data';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import {
  ADVANCE_BULK_SCHEMA,
  ADVISOR_BULK_SCHEMA,
  ASSET_BULK_SCHEMA,
  ASSOCIATE_BULK_SCHEMA,
  ATS_BULK_SCHEMA,
  CLIENT_BULK_SCHEMA,
  CORE_TEAM_BULK_SCHEMA,
  FNF_BULK_SCHEMA,
  HOLIDAY_BULK_SCHEMA,
  LEAVE_BULK_SCHEMA,
  PAYROLL_BULK_SCHEMA,
  REIMBURSEMENT_BULK_SCHEMA,
  buildCsvTemplate,
  parseFlexibleCsv,
} from '../flexibleCsv.engine';
import {
  buildExcelWorkbookBytes,
  colIndexToLetter,
  colLetterToIndex,
  parseExcelWorkbookToCsv,
  unzipEntriesFromBytes,
} from '../excelWorkbook.engine';
import { isCsvHeaderRow, parseCsvLine, resolveCsvClientMatch } from '../csvClientMatcher';
import { filterListItems, parseSmartSearchQuery, type AdvancedFilterConfig } from '../../hooks/useAdvancedListFilter';
import {
  buildEpfoExitForm10Csv,
  buildStatutoryFormRegisterCsv,
  buildTpaInsuranceEndorsementCsv,
  computeComplianceHealth,
  computeExpiryRadar,
  computeFundingCostMargin,
  computeHiringAttritionSummary,
  computeUnbilledWip,
  parseBankReverseFeedCsv,
} from '../misReports.engine';
import { computeClientSlaScorecard, computeRecruiterScorecard } from '../scorecard.engine';
import { computePayroll } from '../payroll.engine';
import { mintId } from '../idGenerator';
import { computePreviewRevision } from '../../components/shared/BulkSalaryRevisionModal';
import { applyGstinAutoFillPatch } from '../../components/shared/GstinPanTanFields';

interface SynthStaff { id: string; empCode: string; fullName: string; dept: string; state: string; gross: number; doj: string; pan: string; }

const SEARCH_CFG: AdvancedFilterConfig<SynthStaff> = {
  getSearchText: (s) => `${s.fullName} ${s.empCode} ${s.dept} ${s.state} ${s.pan}`,
  tokenFields: { dept: (s) => s.dept, state: (s) => s.state, gross: (s) => s.gross },
  facets: [{ key: 'dept', label: 'Department', options: [{ value: 'HR Ops', label: 'HR Ops' }], accessor: (s) => s.dept }],
  numericRange: { label: 'Gross', accessor: (s) => s.gross },
  dateRange: { label: 'DOJ', accessor: (s) => s.doj },
  cohorts: [{ id: 'MISSING_PAN', label: 'Missing PAN', predicate: (s) => !s.pan }],
};

describe('09. Universal Bulk Excel (.xlsx), Strict CSV Matcher, Smart Search & Executive MIS', () => {
  it('generates and round-trips 3-sheet .xlsx workbooks across all 12 HRMS schemas', async () => {
    expect(colIndexToLetter(26)).toBe('AA');
    expect(colLetterToIndex('AZ')).toBe(51);

    const bytes = buildExcelWorkbookBytes({ schema: CLIENT_BULK_SCHEMA, mode: 'full', isTemplate: true });
    expect(bytes[0]).toBe(0x50);
    const entries = await unzipEntriesFromBytes(bytes);
    expect(entries.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(entries.get('xl/worksheets/sheet1.xml')).toContain('<dataValidations');

    const parsed = parseFlexibleCsv(await parseExcelWorkbookToCsv(bytes), CLIENT_BULK_SCHEMA);
    expect(parsed.missingRequiredKeys).toEqual([]);
    expect(parsed.rows).toHaveLength(2);

    const allSchemas = [
      CLIENT_BULK_SCHEMA, ASSOCIATE_BULK_SCHEMA, CORE_TEAM_BULK_SCHEMA, ADVISOR_BULK_SCHEMA,
      ATS_BULK_SCHEMA, PAYROLL_BULK_SCHEMA, REIMBURSEMENT_BULK_SCHEMA, FNF_BULK_SCHEMA,
      HOLIDAY_BULK_SCHEMA, ASSET_BULK_SCHEMA, ADVANCE_BULK_SCHEMA, LEAVE_BULK_SCHEMA,
    ];
    expect(allSchemas).toHaveLength(12);
    allSchemas.forEach((sch) => {
      const p = parseFlexibleCsv(buildCsvTemplate(sch, 'full'), sch);
      expect(p.missingRequiredKeys).toEqual([]);
      expect(p.rows).toHaveLength(2);
    });
  });

  it('strictly matches CSV clients without blind fallback to clients[0]', () => {
    expect(parseCsvLine('Amit,9820199881,"HDFC Bank, Ltd.",26000')).toHaveLength(4);
    expect(isCsvHeaderRow('Full Name,Mobile Number,Joining Date')).toBe(true);
    expect(resolveCsvClientMatch('', SEED_CLIENTS).client).toBeNull();
    expect(resolveCsvClientMatch('Unknown Corp', SEED_CLIENTS).client).toBeNull();
    expect(resolveCsvClientMatch(SEED_CLIENTS[1].id, SEED_CLIENTS).client?.id).toBe(SEED_CLIENTS[1].id);
  });

  it('filters 2,500+ staff records using multi-token queries, facets, numeric/date ranges & cohorts', () => {
    const parsed = parseSmartSearchQuery('deshmukh state:maharashtra gross:>=20000 gross:<=30000');
    expect(parsed.freeTerms).toEqual(['deshmukh']);
    expect(parsed.fieldTokens).toHaveLength(3);

    const states = ['Maharashtra', 'Karnataka', 'Delhi', 'Gujarat'];
    const depts = ['HR Ops', 'Engineering'];
    const data: SynthStaff[] = Array.from({ length: 2_500 }, (_, i) => ({
      id: `s-${i}`, empCode: String(1_000_001 + i), fullName: `Staff ${i} ${i % 10 === 0 ? 'Deshmukh' : 'Sharma'}`,
      dept: depts[i % 2], state: states[i % 4], gross: 20_000 + (i % 10) * 10_000,
      doj: i % 2 === 0 ? '2026-06-15' : '2026-11-20', pan: i % 25 === 0 ? '' : 'ABCPE1234F',
    }));
    const hits = filterListItems(
      data,
      { query: '', facetValues: { dept: 'HR Ops' }, numMin: '20000', numMax: '100000', dateFrom: '2026-01-01', dateTo: '2026-09-01', cohortId: 'MISSING_PAN' },
      SEARCH_CFG
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((r) => r.dept === 'HR Ops' && r.pan === '')).toBe(true);
  });

  it('computes CFO Funding-Cost Margin, WIP, Expiry Radar, Compliance Score, Statutory Registers & Bank Feed', () => {
    const rows = SEED_ASSOCIATES.filter((a) => a.status !== 'Pre-Joining').map((a) => computePayroll(a, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE));
    const funding = computeFundingCostMargin({ monthlyBilling: 1_200_000, monthlyEmployerCtc: 1_050_000, invoices: SEED_INVOICES, notes: SEED_NOTES, clients: SEED_CLIENTS });
    expect(funding.monthlyFundingCost).toBeGreaterThan(0);
    expect(computeUnbilledWip({ activeCycle: 'Dec 2026', clients: SEED_CLIENTS, associates: SEED_ASSOCIATES, payrollRows: rows, claims: [], fnfs: SEED_FNF, invoices: SEED_INVOICES }).totalWip).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(computeExpiryRadar(SEED_CLIENTS, SEED_ASSOCIATES, 365))).toBe(true);
    expect(computeComplianceHealth(SEED_ASSOCIATES, rows, []).score).toBeGreaterThanOrEqual(0);
    expect(computeHiringAttritionSummary(SEED_CANDIDATES, SEED_ASSOCIATES, SEED_FNF).activeHeadcount).toBeGreaterThan(0);
    expect(buildTpaInsuranceEndorsementCsv('additions', 'Dec 2026', SEED_ASSOCIATES, SEED_CLIENTS, SEED_FNF).rowCount).toBeGreaterThan(0);
    expect(buildEpfoExitForm10Csv(SEED_FNF, SEED_ASSOCIATES).rowCount).toBeGreaterThanOrEqual(0);
    expect(buildStatutoryFormRegisterCsv('FormB', 'Dec 2026', SEED_ASSOCIATES, rows, []).rowCount).toBe(rows.length);

    const feed = parseBankReverseFeedCsv(`${SEED_ASSOCIATES[0].empCode},Test,45000,UTR991002,Credited,OK\n${SEED_ASSOCIATES[1].empCode},Test2,32000,UTR991003,Bounced,IFSC Error`, SEED_ASSOCIATES);
    expect(feed[0].status).toBe('Credited');
    expect(feed[1].status).toBe('Bounced');

    expect(computeClientSlaScorecard(SEED_CLIENTS, SEED_CANDIDATES, SEED_ASSOCIATES, SEED_FNF).length).toBeGreaterThan(0);
    expect(computeRecruiterScorecard(['Priya'], SEED_CANDIDATES, SEED_ASSOCIATES, SEED_CLIENTS, SEED_FNF).length).toBeGreaterThan(0);

    // Collision-proof IDs + Shared helpers
    const ids = new Set(Array.from({ length: 5_000 }, () => mintId('bulk')));
    expect(ids.size).toBe(5_000);
    expect(computePreviewRevision(SEED_ASSOCIATES[0], 'percent', 10, 51, { basicMode: 'flat', basicDelta: 0, hraMode: 'flat', hraDelta: 0, specialMode: 'flat', specialDelta: 0, customName: '', customAmount: 0, billRateHikePct: 0 }, DEFAULT_MIN_WAGES_TABLE).newGross).toBeGreaterThan(0);
    expect(applyGstinAutoFillPatch({ gstin: '', pan: '', state: 'Maharashtra', stateCode: '27' }, '29AABCA9921K1Z1').state).toBe('Karnataka');
  });
});