import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setTier } from './tiers.mjs';
import { project } from './scourTestKit.ts';
import { byFixFirst, dropFromFixQueue, fixQueueIn, fixQueueLines, fixQueueOf, runDefectsOf, withDropped, withQueued, writeFixQueue } from './scourFixQueue.mjs';
import { bump, bumpsOf } from './scourBumps.mjs';
import { writeLedger } from './ledger.mjs';

describe('the fix queue', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-queue-'));
    dirs.push(state);
    return { state };
  };

  it('adds at the end, leaving an area already queued where it is, and drops by id', () => {
    expect(withQueued(['a', 'b'], ['c', 'a', 'c'])).toEqual(['a', 'b', 'c']);
    expect(withDropped(['a', 'b', 'c'], ['b', 'x'])).toEqual(['a', 'c']);
  });

  it('lists as blocking only the defects still open, not one a fix outside its runs has fixed', () => {
    const { cfg, git } = project();
    const passes = [1, 2, 3, 4, 5];
    writeLedger(cfg, { area: 'src', commit: git('rev-parse', 'HEAD'), files: ['src/x.ts'], occasions: passes.map((n) => ({ n, source: 'claude', kind: 'review' })),
      defects: ['D1', 'D2'].map((id) => ({ id, claim: id, where: 'src/x.ts:1', sightings: passes })) });
    writeFixQueue(cfg, ['src']);
    const listed = [{ id: 'src', area: 'src', defects: [{ id: 'D1', registry: { status: 'fixed' } }, { id: 'D2' }] }];
    expect(fixQueueIn(cfg, listed, [])[0].blocking).toEqual(['D2']);
  });

  it('never takes an area tiered off from the queue', () => {
    const { cfg } = project();
    writeFixQueue(cfg, ['src', 'docs']);
    setTier(cfg, 'docs', 'off');
    expect(fixQueueIn(cfg, [], []).map((r: { area: string }) => r.area)).toEqual(['src']);
  });

  it('takes areas by priority first, a bumped one still ahead', () => {
    const { cfg } = project();
    writeFixQueue(cfg, ['src', 'docs', 'lib']);
    setTier(cfg, 'lib', '1');
    setTier(cfg, 'src', '5');
    expect(fixQueueIn(cfg, [], []).map((r: { area: string }) => r.area)).toEqual(['lib', 'docs', 'src']);
    bump(cfg, 'fix', ['src']);
    expect(fixQueueIn(cfg, [], []).map((r: { area: string }) => r.area)).toEqual(['src', 'lib', 'docs']);
  });

  it("counts a live run's fixing batch by the fixer's commits, not the log's last counter, which may be its checks", () => {
    const { cfg } = project();
    const ids = Array.from({ length: 13 }, (_, i) => `D${i + 1}`);
    const live = { id: 'src', area: 'src', running: { does: 'fix', max: 1, batches: [{ n: 1, ids }],
      jobs: [{ key: 'b1', step: 'fix', progress: { done: 10, of: 11 }, commits: { done: 13, of: 13 } }] } };
    const [row] = fixQueueIn(cfg, [live], []);
    expect(row.defects).toEqual({ done: 13, of: 13 });
  });

  it('reads a guided run as landing by its lease, so one taken back after a failed verify is fixing', () => {
    const { cfg } = project();
    const guided = (landing: boolean) => ({ id: 'src', area: 'src', fix: { lastRun: { n: 1 } }, running: { does: 'fix', max: 1, guided: true, landing, batches: [{ n: 1, ids: ['D1'] }], jobs: [] } });
    expect(fixQueueIn(cfg, [guided(false)], [{ n: 1, dir: '', jobs: [], record: { batches: [{}] } }])[0].phase).not.toBe('landing');
    expect(fixQueueIn(cfg, [guided(true)], [{ n: 1, dir: '', jobs: [], record: { batches: [{}] } }])[0].phase).toBe('landing');
  });

  it("counts a live run's area open by its tally, its unlanded fixes as fixed, and batches what the run has not landed", () => {
    const { cfg, git } = project();
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    writeLedger(cfg, { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: [defect(1), defect(2), defect(3)] });
    const fixed = (id: string) => ({ id, verdict: 'fixed', line: `[${id}] claim (scour): fixed 1234567890` });
    const runs = [{ n: 7, dir: '/nowhere', jobs: [], record: { area: 'src', batches: [{ n: 1, verify: { ok: true }, verdicts: [fixed('D1'), fixed('D2')] }] } }];
    const live = { id: 'src', area: 'src', fix: { lastRun: { n: 7 } }, running: { does: 'fix', max: 1, guided: true, landing: true, batches: [{ n: 1, ids: ['D1', 'D2', 'D3'] }], jobs: [] } };
    const [row] = fixQueueIn(cfg, [live], runs);
    expect(row).toMatchObject({ areaOpen: 1, areaBatches: 1 });
    expect(row.tally).toMatchObject({ open: 1, fixed: 2 });
    writeFixQueue(cfg, ['src']);
    expect(fixQueueIn(cfg, [{ id: 'src', area: 'src', fix: { lastRun: { n: 7 } } }], runs).find((r: { area: string }) => r.area === 'src')?.open).toBe(1);
  });

  it('lists an unqueued area with defects open to fix after the queued ones, but not one tiered off or with none open', () => {
    const { cfg, git } = project();
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    for (const area of ['src', 'lib', 'docs']) writeLedger(cfg, { area, commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: [defect(1), defect(2)] });
    writeFixQueue(cfg, ['docs']);
    setTier(cfg, 'lib', 'off');
    const shelf = { batches: [{ n: 1, defects: [{ id: 'D1' }, { id: 'D2' }] }], ask: [] };
    const list = ['src', 'lib', 'docs'].map((id) => ({ id, area: id, fix: shelf })).concat([{ id: 'gone', area: 'gone', fix: { batches: [], ask: [] } }]);
    expect(fixQueueIn(cfg, list, []).map((r: { area: string; open: number }) => [r.area, r.open])).toEqual([['docs', 2], ['src', 2]]);
  });

  it('drops an area with its bump, leaving the rest queued and bumped', () => {
    const cfg = cfgIn();
    writeFixQueue(cfg, ['a', 'b', 'c']);
    bump(cfg, 'fix', ['b', 'c']);
    dropFromFixQueue(cfg, ['b']);
    expect(fixQueueOf(cfg)).toEqual(['a', 'c']);
    expect(bumpsOf(cfg).fix).toEqual(['c']);
  });

  it('reads back what it wrote, and an empty queue with no file', () => {
    const cfg = cfgIn();
    expect(fixQueueOf(cfg)).toEqual([]);
    writeFixQueue(cfg, ['routing.tools', 'core.canvas.part4']);
    expect(fixQueueOf(cfg)).toEqual(['routing.tools', 'core.canvas.part4']);
  });

  it('captions a live spot fix spot-fixing while it fixes, and by its phase after', () => {
    const row = { area: 'theme.part1', running: true, spot: true, done: 0, batches: 1, open: null };
    expect(fixQueueLines([row])[1]).toMatch(/spot-fixing 1\/1/);
    expect(fixQueueLines([{ ...row, phase: 'verifying' }])[1]).toMatch(/verifying 1\/1/);
  });

  it("prints a live row's area figures in the open and batches columns, its run's progress after them", () => {
    const line = fixQueueLines([{ area: 'svg.smil', running: true, guided: true, done: 0, batches: 1, open: null, areaOpen: 78, areaBatches: 5, defects: { done: 0, of: 16 } }])[1];
    expect(line).toMatch(/^svg\.smil\s+78\s+5\s+fixing 1\/1 · 0\/16$/);
  });

  it('prints running areas by batch and queued ones by their open defects and batches', () => {
    expect(fixQueueLines([
      { area: 'forge.vite.part2', running: true, done: 2, batches: 8, open: null, areaOpen: 40, areaBatches: 8 },
      { area: 'cursor', running: false, done: 0, open: 14, batches: 2 },
      { area: 'tiles', running: false, done: 0, open: 3, batches: 1, blocking: ['D7', 'D2'] },
    ])).toEqual([
      'area                open  batches  blocking',
      'forge.vite.part2      40        8  fixing 3/8',
      '── cut: the drain runs the areas above ',
      'cursor                14        2',
      'tiles                  3        1  D7 D2',
    ]);
    expect(fixQueueLines([{ area: 'animator.engine', running: true, done: 3, batches: 3, open: null, phase: 'landing' }])[1])
      .toBe('animator.engine       –        –  landing 3/3');
    expect(fixQueueLines([])).toEqual(['the fix queue is empty']);
  });
});

describe('byFixFirst', () => {
  it('puts complete delves first, then the most open defects, ties in queued order, uncounted last', () => {
    const work: Record<string, { open: number | null; complete: boolean } | null> = {
      a: { open: 3, complete: false }, b: { open: 9, complete: false }, c: { open: 3, complete: false }, d: null, e: { open: 12, complete: false },
      f: { open: 2, complete: true }, g: { open: 5, complete: true },
    };
    expect(byFixFirst(['a', 'b', 'c', 'd', 'e', 'f', 'g'], (id: string) => work[id])).toEqual(['g', 'f', 'e', 'b', 'a', 'c', 'd']);
  });

  it('puts a complete delve first only with at least `min` open defects', () => {
    const work: Record<string, { open: number; complete: boolean }> = {
      a: { open: 9, complete: false }, f: { open: 2, complete: true }, g: { open: 5, complete: true },
    };
    expect(byFixFirst(['a', 'f', 'g'], (id: string) => work[id], 3)).toEqual(['g', 'a', 'f']);
  });
});

describe('byFixFirst and cycled areas', () => {
  it('puts every cycled area after those on their first cycle', () => {
    const work: Record<string, { open: number; complete: boolean; cycled?: boolean }> = {
      a: { open: 2, complete: false }, b: { open: 30, complete: true, cycled: true }, c: { open: 9, complete: false },
    };
    expect(byFixFirst(['a', 'b', 'c'], (id: string) => work[id])).toEqual(['c', 'a', 'b']);
  });
});

describe('runDefectsOf', () => {
  const batches = [{ n: 1, ids: ['D1', 'D2', 'D3'] }, { n: 2, ids: ['D4', 'D5'] }, { n: 3, ids: ['D6'] }];

  it("counts finished batches whole and the fixing batch by its commits, over the run's defects", () => {
    expect(runDefectsOf(batches, 1, 'fixing', { done: 1, of: 2 })).toEqual({ done: 4, of: 6 });
    expect(runDefectsOf(batches, 1, 'verifying', { done: 900, of: 18000 })).toEqual({ done: 5, of: 6 });
    expect(runDefectsOf(batches, 0, 'starting', null)).toEqual({ done: 0, of: 6 });
    expect(runDefectsOf(batches, 3, 'landing', null)).toEqual({ done: 6, of: 6 });
  });

  it('is null for a lease that lists no batches', () => {
    expect(runDefectsOf(null, 0, 'fixing', null)).toBeNull();
  });
});
