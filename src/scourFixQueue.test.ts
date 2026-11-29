import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { byFixFirst, fixQueueLines, fixQueueOf, withDropped, withQueued, writeFixQueue } from './scourFixQueue.mjs';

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

  it('reads back what it wrote, and an empty queue with no file', () => {
    const cfg = cfgIn();
    expect(fixQueueOf(cfg)).toEqual([]);
    writeFixQueue(cfg, ['routing.tools', 'core.canvas.part4']);
    expect(fixQueueOf(cfg)).toEqual(['routing.tools', 'core.canvas.part4']);
  });

  it('prints running areas by batch and queued ones by their open defects and batches', () => {
    expect(fixQueueLines([
      { area: 'forge.vite.part2', running: true, done: 2, batches: 8, open: null },
      { area: 'cursor', running: false, done: 0, open: 14, batches: 2 },
    ])).toEqual([
      'area                open  batches',
      'forge.vite.part2       fixing 3/8',
      'cursor                14        2',
    ]);
    expect(fixQueueLines([{ area: 'animator.engine', running: true, done: 3, batches: 3, open: null, phase: 'landing' }])[1])
      .toBe('animator.engine      landing 3/3');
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
