import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { delveCutOf, delveLanesOf, drainDelveCut, liveDelveDrainOf, writeDelveCut } from './scourDelveCut.mjs';

describe("the delve queue's cut", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = (delves = 2) => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-delve-cut-'));
    dirs.push(state);
    return { state, file: join(state, 'config.mjs'), saturate: { delves } };
  };

  it('runs at least one delve at once, even with the cap at 0', () => {
    expect(delveLanesOf(cfgIn(0))).toBe(1);
    expect(delveLanesOf(cfgIn(3))).toBe(3);
  });

  it('ends at once with nothing above the cut, and lets its pid go', async () => {
    const cfg = cfgIn();
    await drainDelveCut(cfg, { root: cfg.state, say: () => {}, liveDelves: () => [], pollMs: 1 });
    expect(liveDelveDrainOf(cfg)).toBeNull();
  });

  it('puts an area back and stops when its delve dies before it starts', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeDelveCut(cfg, ['a', 'b']);
    const said: string[] = [];
    await expect(drainDelveCut(cfg, { root: cfg.state, say: (l: string) => said.push(l), liveDelves: () => [], pollMs: 1 }))
      .rejects.toThrow(/died before it started/);
    expect(delveCutOf(cfg)).toEqual(['a', 'b']);
    expect(said[0]).toMatch(/^delve cut: started a /);
    expect(liveDelveDrainOf(cfg)).toBeNull();
  });

  it('waits while every lane is taken, skipping an area another delve holds', async () => {
    const cfg = cfgIn(1);
    writeDelveCut(cfg, ['held']);
    let checks = 0;
    // The held area's delve ends on the third check; the drain then has nothing it may start but `held` itself, which
    // the test stops it before, by emptying the cut.
    await drainDelveCut(cfg, { root: cfg.state, say: () => {}, pollMs: 1, liveDelves: () => {
      checks += 1;
      if (checks === 3) writeDelveCut(cfg, []);
      return ['held'];
    } });
    expect(checks).toBeGreaterThanOrEqual(3);
  });
});
