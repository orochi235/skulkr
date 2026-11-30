import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { delveCapOf, setDelveCap } from './delveCap.mjs';

describe('the delve cap', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-cap-'));
    dirs.push(state);
    return { state, saturate: { delves: 2 } };
  };

  it('reads the config\'s cap until limits.json names one, then that, keeping limits.json\'s other keys', () => {
    const cfg = cfgIn();
    expect(delveCapOf(cfg)).toBe(2);
    writeFileSync(join(cfg.state, 'limits.json'), '{"fix":3}');
    setDelveCap(cfg, 0);
    expect(delveCapOf(cfg)).toBe(0);
    expect(JSON.parse(readFileSync(join(cfg.state, 'limits.json'), 'utf8'))).toEqual({ fix: 3, delves: 0 });
  });

  it('refuses a cap that is no whole number, and ignores one hand-written wrong', () => {
    const cfg = cfgIn();
    expect(() => setDelveCap(cfg, NaN)).toThrow(/whole number/);
    expect(() => setDelveCap(cfg, -1)).toThrow(/whole number/);
    writeFileSync(join(cfg.state, 'limits.json'), '{"delves":"x"}');
    expect(delveCapOf(cfg)).toBe(2);
  });
});
