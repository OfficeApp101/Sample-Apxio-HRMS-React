import { describe, expect, it } from 'vitest';
import { buildWorkforceDocsZipFilename } from '../../services/documentVault';

describe('27. Phase 12B Bulk Workforce Uploaded Documents Export Naming', () => {
  it('formats ZIP and folder names strictly as <id>_<name>_docs.zip', () => {
    expect(buildWorkforceDocsZipFilename('1000001', 'Aarav Sharma')).toBe('1000001_Aarav_Sharma_docs.zip');
    expect(buildWorkforceDocsZipFilename('CORE-002', 'Priya Nair')).toBe('CORE_002_Priya_Nair_docs.zip');
    expect(buildWorkforceDocsZipFilename('ADV-101', 'Dr. Rajesh K. Iyer')).toBe('ADV_101_Dr_Rajesh_K_Iyer_docs.zip');
    expect(buildWorkforceDocsZipFilename('1000001', 'Aarav Sharma', false)).toBe('1000001_Aarav_Sharma_docs');
  });
});
