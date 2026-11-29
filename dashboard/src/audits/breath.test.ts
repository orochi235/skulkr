import { describe, expect, it } from 'vitest';
import { BREATH_MS, breathAt, outlineOpacityAt, surfaceMixAt } from './breath';

describe('breath', () => {
  it('runs full to rest and back over one period, with no seam at the loop', () => {
    expect(breathAt(0)).toBeCloseTo(1);
    expect(breathAt(BREATH_MS / 2)).toBeCloseTo(0);
    expect(breathAt(BREATH_MS * 3 + 100)).toBeCloseTo(breathAt(100));
    expect(Math.abs(breathAt(BREATH_MS - 1) - breathAt(BREATH_MS))).toBeLessThan(0.001);
  });

  it('keeps the outline lit at rest and returns a surface to its own color', () => {
    expect(outlineOpacityAt(0)).toBeCloseTo(0.35);
    expect(outlineOpacityAt(1)).toBeCloseTo(1);
    expect(surfaceMixAt(0)).toBe(0);
  });
});
