import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { awaitResult, closeTrain, dropTrain, gatherRiders, joinTrain, landsSoon, openTrain, postResults, trainOf } from './scourTrain.mjs';

describe('the landing train', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const cfgIn = () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-train-'));
    dirs.push(state);
    return { state, saturate: {} };
  };
  const trainFile = (cfg: { state: string }) => join(cfg.state, 'scour', 'landing-train.json');
  /** A train led by another live process: this test's parent. */
  const otherLeader = (cfg: { state: string }, extra = {}) => {
    mkdirSync(join(cfg.state, 'scour'), { recursive: true });
    writeFileSync(trainFile(cfg), JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), open: true, leader: { area: 'a', branch: 'scour1-a-b1' }, riders: [], results: {}, ...extra }));
  };

  it('counts a run as landing soon only while its last batch verifies', () => {
    expect(landsSoon({ max: 2, done: 1, steps: ['verify'] })).toBe(true);
    expect(landsSoon({ max: 2, done: 1, steps: ['fix'] })).toBe(false);
    expect(landsSoon({ max: 2, done: 0, steps: ['verify'] })).toBe(false);
    expect(landsSoon({ max: 2, done: 2, steps: [] })).toBe(false);
    expect(landsSoon({ max: null, done: 0, steps: ['verify'] })).toBe(false);
  });

  it('lets a run join another live process\'s open train, but not its own or a closed one', async () => {
    const cfg = cfgIn();
    expect(await joinTrain(cfg, { area: 'b', branch: 'scour2-b-b1', tip: 'abc' })).toBe(false);
    otherLeader(cfg);
    expect(await joinTrain(cfg, { area: 'b', branch: 'scour2-b-b1', tip: 'abc' })).toBe(true);
    expect(trainOf(cfg).riders.map((r: { area: string }) => r.area)).toEqual(['b']);
    otherLeader(cfg, { open: false });
    expect(await joinTrain(cfg, { area: 'c', branch: 'scour3-c-b1', tip: 'def' })).toBe(false);
  });

  it('opens, closes to joiners, posts results, and drops its own train', async () => {
    const cfg = cfgIn();
    expect(await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' })).toBe(true);
    expect(await openTrain(cfg, { area: 'x', branch: 'scour9-x-b1' })).toBe(false);
    expect(await joinTrain(cfg, { area: 'b', branch: 'scour2-b-b1', tip: 'abc' })).toBe(false);
    expect(await closeTrain(cfg)).toEqual([]);
    await postResults(cfg, { b: { landed: true, report: 'main fast-forwarded' } });
    expect(JSON.parse(readFileSync(trainFile(cfg), 'utf8')).results.b.landed).toBe(true);
    dropTrain(cfg);
    expect(trainOf(cfg)).toBeNull();
  });

  it('treats a train whose leader died as none', () => {
    const cfg = cfgIn();
    otherLeader(cfg, { pid: 999_999 });
    expect(trainOf(cfg)).toBeNull();
  });

  it('hands a rider the result its leader posts, and null once the train is gone', async () => {
    const cfg = cfgIn();
    otherLeader(cfg, { results: { b: { landed: true, report: 'green' } } });
    expect(await awaitResult(cfg, 'b', process.ppid, { pollMs: 5 })).toEqual({ landed: true, report: 'green' });
    rmSync(trainFile(cfg));
    expect(await awaitResult(cfg, 'b', process.ppid, { pollMs: 5 })).toBeNull();
  });

  it('as leader, closes at once with no run landing soon and the merge lock free', async () => {
    const cfg = cfgIn();
    await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' });
    expect(await gatherRiders(cfg, 'a', { waitMs: 60_000, pollMs: 5, say: () => {} })).toEqual([]);
    expect(trainOf(cfg).open).toBe(false);
  });
});
