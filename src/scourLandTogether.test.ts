import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { landTogether } from './scourLandTogether.mjs';

describe('landTogether', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); process.exitCode = 0; });

  it('starts each area\'s --land at once, logs each, and reports how each ended', async () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-land-'));
    dirs.push(state);
    const bin = join(state, 'fake.mjs');
    writeFileSync(bin, "const area = process.argv[4]; console.log(`args ${process.argv.slice(2).join(' ')}`); process.exit(area === 'bad' ? 3 : 0);\n");
    const lines: string[] = [];
    const result = await landTogether({ state, file: '/x/config.mjs' }, ['a', 'bad'], { root: state, say: (l: string) => lines.push(l), bin });
    expect(result).toEqual([{ area: 'a', code: 0 }, { area: 'bad', code: 3 }]);
    expect(readFileSync(join(state, 'scour', 'land-a.log'), 'utf8')).toBe('args scour fix a --land --config /x/config.mjs\n');
    expect(lines.at(-2)).toBe('land: a ended: args scour fix a --land --config /x/config.mjs');
    expect(lines.at(-1)).toMatch(/^land: bad failed \(exit 3\)/);
    expect(process.exitCode).toBe(1);
  });

  it('refuses an area named twice', async () => {
    await expect(landTogether({ state: '/nowhere', file: '/x' }, ['a', 'a'], { root: '/', say: () => {} })).rejects.toThrow('named twice: a');
  });
});
