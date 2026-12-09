import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BREATH_MS, surfaceMixAt } from './breath';

describe('breath', () => {
  it('returns a surface to its own color at rest', () => {
    expect(surfaceMixAt(0)).toBe(0);
  });

  it("matches the fix shelf's breathe animation", () => {
    const css = readFileSync(join(__dirname, '../saturation/FixShelf.module.css'), 'utf8');
    expect(css).toContain(`animation: breathe ${BREATH_MS / 1000}s ease-in-out infinite`);
    expect(css).toMatch(/@keyframes breathe \{\s*50% \{ opacity: 0\.45; \}/);
    expect(readFileSync(join(__dirname, 'Treemap.module.css'), 'utf8')).toContain(`animation: breathe ${BREATH_MS / 1000}s ease-in-out infinite`);
  });
});
