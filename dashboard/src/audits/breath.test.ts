import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BREATH_MS, breathAt, outlineOpacityAt, surfaceMixAt } from './breath';

describe('breath', () => {
  it('runs full to rest and back over one period, with no seam at the loop', () => {
    expect(breathAt(0)).toBeCloseTo(1);
    expect(breathAt(BREATH_MS / 2)).toBeCloseTo(0);
    expect(breathAt(BREATH_MS * 3 + 100)).toBeCloseTo(breathAt(100));
    expect(Math.abs(breathAt(BREATH_MS - 1) - breathAt(BREATH_MS))).toBeLessThan(0.001);
  });

  it('eases out of rest smoothly, with no step between frames', () => {
    let worst = 0;
    for (let ms = BREATH_MS / 2; ms < BREATH_MS; ms += 16) worst = Math.max(worst, Math.abs(breathAt(ms + 16) - breathAt(ms)));
    expect(worst).toBeLessThan(0.04);
  });

  it('keeps the outline lit at rest and returns a surface to its own color', () => {
    expect(outlineOpacityAt(0)).toBeCloseTo(0.45);
    expect(outlineOpacityAt(1)).toBeCloseTo(1);
    expect(surfaceMixAt(0)).toBe(0);
  });

  it("matches the fix shelf's breathe animation", () => {
    const css = readFileSync(join(__dirname, '../saturation/FixShelf.module.css'), 'utf8');
    expect(css).toContain(`animation: breathe ${BREATH_MS / 1000}s ease-in-out infinite`);
    expect(css).toMatch(/@keyframes breathe \{\s*50% \{ opacity: 0\.45; \}/);
  });
});
