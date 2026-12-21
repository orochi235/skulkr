import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jamLine, jamsOf, stalledIn } from './jams.mjs';
import { aboveCutOf } from './scourAbove.mjs';
import { cutOf, holdDrain, writeCut } from './scourCut.mjs';
import { writeFixQueue } from './scourFixQueue.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

const at = '2026-12-09T00:45:00.000Z';
const now = Date.parse('2026-12-09T01:10:00.000Z');

describe('jamsOf', () => {
  it('finds the deadlock of a gate holder waiting for the merge lock and a lock holder waiting for the gate', () => {
    const locks = [
      { lock: 'the merge lock', holder: { pid: 412, who: 'scour fix 412', at }, waiters: [{ pid: 398, who: 'scour fix 398' }, { pid: 409, who: 'scour fix 409' }] },
      { lock: 'the fleet gate', holder: { pid: 398, who: 'round 398', at }, waiters: [{ pid: 412, who: 'round 412' }] },
    ];
    const jams = jamsOf(locks, { holdMin: 120, now });
    expect(jams).toHaveLength(1);
    expect(jams[0].cycle.map((p: { pid: number }) => p.pid).sort()).toEqual([398, 412]);
    expect(jamLine(jams[0])).toMatch(/^jam: deadlock: .*waits for the (merge lock|fleet gate)/);
  });

  it('finds no jam in a queue that drains, and a long hold past the limit', () => {
    const locks = [
      { lock: 'the merge lock', holder: { pid: 1, who: 'a', at }, waiters: [{ pid: 2, who: 'b' }] },
      { lock: 'the fleet gate', holder: { pid: 1, who: 'a', at }, waiters: [{ pid: 3, who: 'c' }] },
    ];
    expect(jamsOf(locks, { holdMin: 120, now })).toEqual([]);
    expect(jamsOf(locks, { holdMin: 20, now }).map((j: { kind: string; minutes: number }) => [j.kind, j.minutes])).toEqual([['long', 25], ['long', 25]]);
  });
});

describe('stalledIn', () => {
  it('names a queue with areas above its cut once no drain is live and it is not paused', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-jams-'));
    try {
      const cfg = { state, record: { dir: '.skulkr' }, saturate: {} };
      writeCut(cfg, 'delve', ['a', 'b']);
      const release = holdDrain(cfg, 'delve');
      expect(stalledIn(cfg)).toEqual([]);
      release();
      expect(stalledIn(cfg)).toEqual([{ kind: 'stalled', queue: 'delve', waiting: 2 }]);
      expect(jamLine(stalledIn(cfg)[0])).toBe('jam: the delve queue has 2 above its cut and no drain; `skulkr scour delve drain` starts one');
      writeFileSync(join(scourStateDirOf(cfg), 'pause.json'), JSON.stringify({ delve: '2026-12-14T00:00:00Z' }));
      expect(stalledIn(cfg)).toEqual([]);
    } finally { rmSync(state, { recursive: true, force: true }); }
  });

  it('names a stalled triage queue', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-jams-'));
    try {
      const cfg = { state, record: { dir: '.skulkr' }, saturate: {} };
      writeCut(cfg, 'triage', ['a']);
      expect(stalledIn(cfg)).toEqual([{ kind: 'stalled', queue: 'triage', waiting: 1 }]);
    } finally { rmSync(state, { recursive: true, force: true }); }
  });

  it('counts only the fix cut\'s areas the queue still holds, as its drain does (aboveCutOf)', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-jams-'));
    try {
      const cfg = { state, record: { dir: '.skulkr' }, saturate: {} };
      writeFixQueue(cfg, ['a']);
      writeCut(cfg, 'fix', ['a', 'gone']);
      expect(stalledIn(cfg)).toEqual([{ kind: 'stalled', queue: 'fix', waiting: 1 }]);
      expect(aboveCutOf(cfg, 'fix', { prune: true })).toEqual(['a']);
      expect(cutOf(cfg, 'fix')).toEqual(['a']);
    } finally { rmSync(state, { recursive: true, force: true }); }
  });
});
