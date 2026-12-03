import { describe, expect, it } from 'vitest';
import { bump, bumpsOf } from './scourBumps.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { fixQueueOf, setFixHold, writeFixQueue } from './scourFixQueue.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { project } from './scourTestKit.ts';
import { setTier } from './tiers.mjs';

describe('releaseFinished', () => {
  const queued = () => {
    const { cfg } = project(['a', 'b']);
    for (const kind of ['delve', 'fix'] as const) {
      bump(cfg, kind, ['a', 'b']);
      writeCut(cfg, kind, ['a', 'b']);
    }
    writeFixQueue(cfg, ['a', 'b']);
    return cfg;
  };

  it("takes a finished job's area off that queue's cut and bumps, and the fix queue for a fix", () => {
    const cfg = queued();
    expect(releaseFinished(cfg, 'fix', 'a')).toBe(true);
    expect([cutOf(cfg, 'fix'), bumpsOf(cfg).fix, fixQueueOf(cfg)]).toEqual([['b'], ['b'], ['b']]);
    expect([cutOf(cfg, 'delve'), bumpsOf(cfg).delve]).toEqual([['a', 'b'], ['a', 'b']]);
    expect(releaseFinished(cfg, 'delve', 'b')).toBe(true);
    expect([cutOf(cfg, 'delve'), bumpsOf(cfg).delve, fixQueueOf(cfg)]).toEqual([['a'], ['a'], ['b']]);
  });

  it('leaves a pinned area queued, and a fix hold keeps its area on the fix queue', () => {
    const cfg = queued();
    setTier(cfg, 'a', 'pin');
    expect(releaseFinished(cfg, 'delve', 'a')).toBe(false);
    expect(cutOf(cfg, 'delve')).toEqual(['a', 'b']);
    setFixHold(cfg, 'b', 'D4');
    expect(releaseFinished(cfg, 'fix', 'b')).toBe(false);
    expect(fixQueueOf(cfg)).toEqual(['a', 'b']);
  });
});
