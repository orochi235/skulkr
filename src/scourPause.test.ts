import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { drainCut } from './scourCut.mjs';
import { isPaused, pauseCommand, pausesOf, waitWhilePaused } from './scourPause.mjs';

describe('skulkr scour pause', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-pause-'));
    dirs.push(state);
    return { state };
  };
  const pause = (cfg: object, words: string[], clear = false, live: Record<string, string[]> = {}) => {
    const said: string[] = [];
    pauseCommand(cfg, words, { clear }, (l: string) => said.push(l), (kind: string) => live[kind] ?? []);
    return said;
  };

  it('pauses both kinds, or those named, and takes each back with --clear', () => {
    const cfg = cfgIn();
    expect(pause(cfg, ['fix'], false, { fix: ['src'] })).toEqual(['fix: paused; src holds after its current batch, and the drain starts none']);
    expect([isPaused(cfg, 'delve'), isPaused(cfg, 'fix')]).toEqual([false, true]);
    expect(pause(cfg, [])).toEqual(['delve: not paused', expect.stringMatching(/^fix: paused since /), expect.stringMatching(/^pause one with/)]);
    expect(Object.keys(pausesOf(cfg))).toEqual(['fix']);
    pause(cfg, ['delve', 'fix']);
    expect(Object.keys(pausesOf(cfg)).sort()).toEqual(['delve', 'fix']);
    pause(cfg, ['delve'], true);
    expect([isPaused(cfg, 'delve'), isPaused(cfg, 'fix')]).toEqual([false, true]);
    pause(cfg, [], true);
    expect(pausesOf(cfg)).toEqual({});
    expect(() => pause(cfg, ['split'])).toThrow('not split');
  });

  it('holds a drain from starting anything until the pause clears', async () => {
    const cfg = cfgIn();
    pause(cfg, ['fix']);
    let above = ['a'];
    const started: string[] = [];
    const said: string[] = [];
    const done = drainCut(cfg, 'fix', {
      above: () => above, live: () => [], putBack: () => {}, lanes: () => 1, refill: () => true, say: (l: string) => said.push(l), label: 'fix queue', logOf: (id: string) => id, pollMs: 5,
      paused: () => isPaused(cfg, 'fix'),
      start: async (id: string) => { started.push(id); above = []; return { exitCode: 0 }; },
    });
    await new Promise((r) => setTimeout(r, 40));
    expect(started).toEqual([]);
    pause(cfg, ['fix'], true);
    await done;
    expect(started).toEqual(['a']);
    expect(said[0]).toMatch(/^fix queue: paused/);
    expect(said[1]).toBe('fix queue: resumed');
  });

  it('waits a run while paused, ending on a clear or on its until', async () => {
    const cfg = cfgIn();
    const say = () => {};
    expect(await waitWhilePaused(cfg, 'delve', { say, label: 'x' })).toBe(false);
    pause(cfg, ['delve']);
    let halted = false;
    const waiting = waitWhilePaused(cfg, 'delve', { say, label: 'x', until: () => halted, pollMs: 5 });
    setTimeout(() => { halted = true; }, 20);
    expect(await waiting).toBe(true);
    expect(isPaused(cfg, 'delve')).toBe(true);
    const again = waitWhilePaused(cfg, 'delve', { say, label: 'x', pollMs: 5 });
    setTimeout(() => pause(cfg, ['delve'], true), 20);
    expect(await again).toBe(true);
  });
});
