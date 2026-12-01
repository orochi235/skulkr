import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { drainFixQueue, fixQueueLines, fixQueueOf, writeFixQueue } from './scourFixQueue.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { fixRunOf, holdDrain, liveDrainOf, withRunFirst, writeFixRun } from './scourFixRun.mjs';

describe("the fix queue's cut", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-cut-'));
    dirs.push(state);
    return { state, file: join(state, 'config.mjs'), saturate: { spotFix: 'run', stopSeen: 5 } };
  };

  it('puts the areas above the cut first, in its order, marked run', () => {
    const rows = ['a', 'b', 'c', 'd'].map((area) => ({ area, running: false }));
    expect(withRunFirst(rows, ['c', 'a']).map((r) => `${r.area}${'run' in r ? '*' : ''}`)).toEqual(['c*', 'a*', 'b', 'd']);
  });

  it('draws the cut under the live and run rows, at the top when there are none', () => {
    const rows = [
      { area: 'x', running: true, done: 0, batches: 1, open: null },
      { area: 'a', running: false, run: true, open: 3, batches: 1 },
      { area: 'b', running: false, open: 2, batches: 1 },
    ];
    expect(fixQueueLines(rows).findIndex((l: string) => l.startsWith('── cut'))).toBe(3);
    expect(fixQueueLines(rows.slice(2)).findIndex((l: string) => l.startsWith('── cut'))).toBe(1);
  });

  it('records the live drain and lets it go', () => {
    const cfg = cfgIn();
    expect(liveDrainOf(cfg)).toBeNull();
    const release = holdDrain(cfg);
    expect(liveDrainOf(cfg)).toBe(process.pid);
    release();
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('puts an area back and stops when its fix run dies before it starts', async () => {
    const cfg = { ...cfgIn(), file: '/nonexistent/config.mjs' };
    writeFixQueue(cfg, ['a', 'b']);
    writeFixRun(cfg, ['b']);
    const said: string[] = [];
    await expect(drainFixQueue(cfg, { liveFixes: () => [], landing: () => false, root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 }))
      .rejects.toThrow(/died before it started/);
    expect(fixQueueOf(cfg)).toEqual(['b', 'a']);
    expect(fixRunOf(cfg)).toEqual(['b']);
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('ends at once with nothing above the cut, leaving the queue, and prunes areas no longer queued', async () => {
    const cfg = cfgIn();
    writeFixQueue(cfg, ['a', 'b']);
    writeFixRun(cfg, ['gone']);
    const said: string[] = [];
    await drainFixQueue(cfg, { liveFixes: () => [], landing: () => false, root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 });
    expect(fixQueueOf(cfg)).toEqual(['a', 'b']);
    expect(fixRunOf(cfg)).toEqual([]);
    expect(said).toEqual([]);
    expect(liveDrainOf(cfg)).toBeNull();
  });

  it('says once why it starts nothing while every area above the cut waits on a hand spot fix', async () => {
    const base = cfgIn();
    const cfg = { ...base, saturate: { ...base.saturate, spotFix: 'hand' } };
    for (const area of ['a', 'b']) {
      mkdirSync(join(scourStateDirOf(cfg), area), { recursive: true });
      writeFileSync(join(scourStateDirOf(cfg), area, 'ledger.json'), JSON.stringify({ area, occasions: [], defects: [{ id: 'D4', sightings: [1, 2, 3, 4, 5] }] }));
    }
    writeFixQueue(cfg, ['a', 'b']);
    writeFixRun(cfg, ['a', 'b']);
    const said: string[] = [];
    let checks = 0;
    const settle = () => { if (++checks > 3) throw new Error('enough'); return undefined; };
    await expect(drainFixQueue(cfg, { lanes: () => 2, settle, liveFixes: () => [], landing: () => false, root: cfg.state, say: (l: string) => said.push(l), pollMs: 1 }))
      .rejects.toThrow('enough');
    expect(said).toEqual(["fix queue: 0 of 2 lanes busy, but every area above the cut waits on a hand spot fix's ruling: a, b"]);
    expect(fixQueueOf(cfg)).toEqual(['a', 'b']);
  });
});
