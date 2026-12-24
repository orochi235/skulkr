import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaseAt, takeLease, waitForLease } from './lease.mjs';
import {
  areasHeld, claimRound, lendMergeLock, mergeLock, claimedRounds, clearStatus, lastFinished, lastStartedAt, liveRuns, nightsAt, pruneRuns, requestStop, runDir,
  stopRequested, writeStatus, writeSummary,
} from './runs.mjs';

const RUNS = join(import.meta.dirname, 'runs.mjs');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-runs-'));
  dirs.push(dir);
  return dir;
};
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid as number;

/** Claims a round from `from` in a process of its own, and answers the round it got. */
const claimElsewhere = (dir: string, from: number) =>
  new Promise<number>((resolve, reject) => {
    const code = `import(${JSON.stringify(RUNS)}).then((m) => console.log(m.claimRound(${from}, process.argv[1])))`;
    const child = spawn(process.execPath, ['-e', code, dir], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (status) => (status === 0 ? resolve(Number(out)) : reject(new Error(`exit ${status}`))));
  });

describe('claimRound', () => {
  it('gives each of several processes starting at once a round of its own', async () => {
    const dir = state();
    const got = await Promise.all(Array.from({ length: 6 }, () => claimElsewhere(dir, 42)));
    expect([...got].sort((a, b) => a - b)).toEqual([42, 43, 44, 45, 46, 47]);
    expect(claimedRounds(dir).sort()).toEqual(['42', '43', '44', '45', '46', '47']);
  });

  it('skips a round already claimed', () => {
    const dir = state();
    expect(claimRound(5, dir)).toBe(5);
    expect(claimRound(5, dir)).toBe(6);
    expect(existsSync(runDir(6, dir))).toBe(true);
  });
});

describe('live runs', () => {
  it('are the runs whose pid is alive, and what they hold is the union of their areas', () => {
    const dir = state();
    for (const round of [41, 42, 43]) claimRound(round, dir);
    writeStatus(41, { step: 'review', areas: ['core.canvas', 'apps.chart'] }, dir);
    writeStatus(42, { step: 'fleet', areas: ['ui.menu'] }, dir);
    writeFileSync(join(runDir(43, dir), 'status.json'), JSON.stringify({ pid: deadPid(), areas: ['gone'] }));
    expect(liveRuns(dir).map((r) => [r.round, r.step])).toEqual([[41, 'review'], [42, 'fleet']]);
    expect([...areasHeld(dir)].sort()).toEqual(['apps.chart', 'core.canvas', 'ui.menu']);
    clearStatus(41, dir);
    expect([...areasHeld(dir)]).toEqual(['ui.menu']);
  });

  it('stop one run without touching another', () => {
    const dir = state();
    claimRound(1, dir);
    claimRound(2, dir);
    requestStop(2, dir);
    expect([stopRequested(1, dir), stopRequested(2, dir)]).toEqual([false, true]);
  });
  it('leave out a status written before this machine booted, whose pid may be another process now', () => {
    const dir = state();
    claimRound(1, dir);
    const before = new Date(Date.now() - uptime() * 1000 - 3_600_000).toISOString();
    writeFileSync(join(runDir(1, dir), 'status.json'), JSON.stringify({ pid: process.pid, started: before, at: before }));
    expect(liveRuns(dir)).toEqual([]);
  });
});

describe('finished runs', () => {
  it('the last finished is the one that ended last, and the last started counts live runs too', () => {
    const dir = state();
    for (const round of [1, 2, 3]) claimRound(round, dir);
    writeSummary(1, { round: 1, started: '2026-11-17T23:00:00Z', ended: '2026-11-18T06:00:00Z' }, dir);
    writeSummary(2, { round: 2, started: '2026-11-18T23:00:00Z', ended: '2026-11-19T02:00:00Z' }, dir);
    expect(lastFinished(dir)?.round).toBe(2);
    writeStatus(3, { started: '2026-11-19T12:00:00Z' }, dir);
    expect(lastStartedAt(dir)?.toISOString()).toBe('2026-11-19T12:00:00.000Z');
    expect(lastFinished(state())).toBeUndefined();
  });

  it('counts a run that left the live list without a summary, so a service restart does not start another night', () => {
    const dir = state();
    claimRound(4, dir);
    writeFileSync(join(runDir(4, dir), 'status.json'), JSON.stringify({ round: 4, started: '2026-11-20T04:12:00Z', pid: 999999 }));
    expect(liveRuns(dir)).toEqual([]);
    expect(lastStartedAt(dir)?.toISOString()).toBe('2026-11-20T04:12:00.000Z');
  });

  it('pruning keeps the newest and every live run', () => {
    const dir = state();
    for (const round of [1, 2, 3, 4, 5]) claimRound(round, dir);
    writeStatus(1, { areas: [] }, dir);
    mkdirSync(join(runDir(2, dir), 'x'));
    pruneRuns(2, dir);
    expect(claimedRounds(dir).sort()).toEqual(['1', '4', '5']);
  });
});

describe('nightsAt', () => {
  it("answers the other runs' nights at one commit, newest first, from a stopped run's status or a finished one's summary", () => {
    const dir = state();
    for (const r of [52, 53, 54, 55]) claimRound(r, dir);
    writeStatus(52, { commit: 'c1', nightDir: '/n/52' }, dir);
    writeSummary(53, { commit: 'c1', nightDir: '/n/53' }, dir);
    writeSummary(54, { commit: 'c2', nightDir: '/n/54' }, dir);
    writeStatus(55, { commit: 'c1', nightDir: '/n/55' }, dir);
    expect(nightsAt('c1', dir, 55)).toEqual(['/n/53', '/n/52']);
  });
});

describe('lending the merge lock', () => {
  /** Writes a record for a live process other than this one (the test runner's parent) under `dir`. */
  const other = (dir: string, record: object) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${process.ppid}.json`), JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), ...record }));
  };
  const quiet = { say: () => {}, setStep: () => {}, prefix: 'capstone' };

  it('keeps the lock through the work when no landing waits', async () => {
    const dir = state();
    const release = takeLease(mergeLock(dir), { round: 1 })!;
    const held: unknown[] = [];
    const work = Promise.resolve().then(() => held.push(leaseAt(mergeLock(dir))?.round));
    const lent = await lendMergeLock(dir, { round: 1 }, release, work, quiet);
    expect(held).toEqual([1]);
    expect(lent.release).toBe(release);
    release();
  });

  it('gives the lock up while the work runs when a landing waits, and takes it back after', async () => {
    const dir = state();
    const path = mergeLock(dir);
    const release = takeLease(path, { round: 1 })!;
    other(`${path}.waiting`, { round: 2 });
    const said: string[] = [];
    let during: unknown;
    const work = Promise.resolve().then(() => {
      during = { lock: leaseAt(path), claims: readdirSync(`${path}.next`) };
      return 'repaired';
    });
    const lent = await lendMergeLock(dir, { round: 1 }, release, work, { ...quiet, say: (l: string) => said.push(l) });
    expect(during).toEqual({ lock: undefined, claims: [`${process.pid}.json`] });
    expect(lent.result).toBe('repaired');
    expect(leaseAt(path)).toMatchObject({ pid: process.pid, round: 1 });
    expect(readdirSync(`${path}.next`)).toEqual([]);
    expect(said).toEqual(['capstone: gave up the merge lock to round 2 while repairing', 'capstone: took the merge lock back']);
    lent.release();
  });

  it('gives the lock up to a landing that comes to wait while the work runs', async () => {
    const dir = state();
    const path = mergeLock(dir);
    const release = takeLease(path, { round: 1 })!;
    let finish = () => {};
    const work = new Promise<string>((resolve) => { finish = () => resolve('repaired'); });
    const lending = lendMergeLock(dir, { round: 1 }, release, work, { ...quiet, pollMs: 5 });
    await new Promise((r) => setTimeout(r, 20));
    expect(leaseAt(path)).toMatchObject({ round: 1 });
    other(`${path}.waiting`, { round: 2 });
    await vi.waitFor(() => expect(leaseAt(path)).toBeUndefined());
    finish();
    const lent = await lending;
    expect(lent.result).toBe('repaired');
    expect(leaseAt(path)).toMatchObject({ round: 1 });
    lent.release();
  });

  it('lets a waiter in ahead of a claim still repairing, and none ahead of a ready one', async () => {
    const path = mergeLock(state());
    other(`${path}.next`, { yielded: new Date().toISOString(), ready: false });
    const release = takeLease(path)!;
    expect(release).toBeTypeOf('function');
    release();
    other(`${path}.next`, { yielded: new Date().toISOString(), ready: true });
    expect(takeLease(path)).toBeUndefined();
  });

  it('announces a waiter while it waits, and clears it once it takes the lock', async () => {
    const path = mergeLock(state());
    writeFileSync(path, JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), round: 1 }));
    let seen: string[] = [];
    const waiting = waitForLease(path, { round: 2 }, { pollMs: 5, onWait: () => (seen = readdirSync(`${path}.waiting`)) });
    await new Promise((resolve) => setTimeout(resolve, 20));
    rmSync(path);
    const release = await waiting;
    expect(seen).toEqual([`${process.pid}.json`]);
    expect(readdirSync(`${path}.waiting`)).toEqual([]);
    release();
  });
});
