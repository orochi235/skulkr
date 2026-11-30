import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bump, bumpsOf, withBumped, withBumpsFirst } from './scourBumps.mjs';
import { fixQueueIn, writeFixQueue } from './scourFixQueue.mjs';

describe('bumps', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-bumps-'));
    dirs.push(state);
    return { state, saturate: { fixFirstMin: 3 } };
  };

  it('moves a bumped area to the head, newest first, and clears it', () => {
    expect(withBumped(['a', 'b'], ['b'])).toEqual(['b', 'a']);
    expect(withBumped(['a', 'b'], ['c'])).toEqual(['c', 'a', 'b']);
    expect(withBumped(['a', 'b'], ['a'], true)).toEqual(['b']);
  });

  it('puts bumped ids first in bump order, the rest in their own order', () => {
    expect(withBumpsFirst(['a', 'b', 'c', 'd'], ['d', 'x', 'b'])).toEqual(['d', 'b', 'a', 'c']);
    expect(withBumpsFirst([{ id: 'a' }, { id: 'b' }], ['b'], (c: { id: string }) => c.id)).toEqual([{ id: 'b' }, { id: 'a' }]);
  });

  it('keeps each queue apart and reads back empty with no file', () => {
    const cfg = cfgIn();
    expect(bumpsOf(cfg)).toEqual({ delve: [], fix: [] });
    bump(cfg, 'delve', ['a']);
    bump(cfg, 'fix', ['b']);
    bump(cfg, 'fix', ['c']);
    expect(bumpsOf(cfg)).toEqual({ delve: ['a'], fix: ['c', 'b'] });
  });

  it('heads the fix queue with a bumped area', () => {
    const cfg = cfgIn();
    writeFixQueue(cfg, ['a', 'b', 'c']);
    bump(cfg, 'fix', ['c']);
    expect(fixQueueIn(cfg, [], []).map((r: { area: string }) => r.area)).toEqual(['c', 'a', 'b']);
  });
});
