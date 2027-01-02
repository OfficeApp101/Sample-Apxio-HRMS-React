import { describe, expect, it } from 'vitest';
import { resolveDeviceTier } from '../../hooks/useViewportMode';

describe('24. UI Pass 1 Auto-Responsive Device Resolution Alignment', () => {
  it('classifies mobile, tablet, laptop, desktop & ultrawide screen widths accurately', () => {
    expect(resolveDeviceTier(390)).toBe('mobile');
    expect(resolveDeviceTier(820)).toBe('tablet');
    expect(resolveDeviceTier(1366)).toBe('laptop');
    expect(resolveDeviceTier(1600)).toBe('desktop');
    expect(resolveDeviceTier(2560)).toBe('ultrawide');
  });
});
