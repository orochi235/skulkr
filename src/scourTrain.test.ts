import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handFleetToGate } from './fleet.mjs';
import { awaitResult, boardTrain, closeTrain, dropTrain, etasOf, gatherRiders, isLanding, joinTrain, landsSoon, lanesOfRiders, openTrain, postResults, soonToLandIn, trainOf, verifySecondsIn } from './scourTrain.mjs';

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

  it("lets a guided group ride, its other areas' lanes landing in the leader's batch", async () => {
    const cfg = cfgIn();
    otherLeader(cfg);
    const lanes = [{ area: 'c', branch: 'scour2-group-b1' }, { area: 'd', branch: 'scour2-group-b1' }];
    expect(await joinTrain(cfg, { area: 'b', branch: 'scour2-group-b1', tip: 'abc', lanes })).toBe(true);
    expect(lanesOfRiders(trainOf(cfg).riders)).toEqual([
      { area: 'b', branch: 'scour2-group-b1' }, { area: 'c', branch: 'scour2-group-b1' }, { area: 'd', branch: 'scour2-group-b1' },
    ]);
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

  it('hands a rider the result its leader posts, though a newer train replaced the leader\'s, and null once the leader died without one', async () => {
    const cfg = cfgIn();
    mkdirSync(join(cfg.state, 'scour'), { recursive: true });
    const alive = { pid: process.ppid, at: new Date().toISOString() };
    writeFileSync(join(cfg.state, 'scour', `landing-results-${process.ppid}.json`), JSON.stringify({ results: { b: { landed: true, report: 'green' } } }));
    otherLeader(cfg, { pid: 999_999_999 });
    expect(await awaitResult(cfg, 'b', alive, { pollMs: 5 })).toEqual({ landed: true, report: 'green' });
    expect(await awaitResult(cfg, 'c', { pid: 999_999_999, at: alive.at }, { pollMs: 5 })).toBeNull();
  });

  it("waits past the results its leader posted for an earlier train of its own", async () => {
    const cfg = cfgIn();
    mkdirSync(join(cfg.state, 'scour'), { recursive: true });
    const file = join(cfg.state, 'scour', `landing-results-${process.ppid}.json`);
    const leader = { pid: process.ppid, at: new Date().toISOString() };
    writeFileSync(file, JSON.stringify({ results: { b: { landed: false, report: 'red' } }, done: new Date(Date.now() - 3_600_000).toISOString() }));
    const got = awaitResult(cfg, 'b', leader, { pollMs: 5 });
    await new Promise((r) => setTimeout(r, 30));
    writeFileSync(file, JSON.stringify({ results: { b: { landed: true, report: 'green' } }, done: new Date(Date.now() + 1000).toISOString() }));
    expect(await got).toEqual({ landed: true, report: 'green' });
  });

  it('as leader, closes at once with no run landing soon and the merge lock free', async () => {
    const cfg = cfgIn();
    await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' });
    expect(await gatherRiders(cfg, 'a', { waitMs: 60_000, pollMs: 5, say: () => {} })).toEqual([]);
    expect(trainOf(cfg).open).toBe(false);
  });

  it('as leader, says once that it waits for a held merge lock, naming its holder, and closes once it frees', async () => {
    const cfg = cfgIn();
    await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' });
    const lock = join(cfg.state, 'merge.lock');
    writeFileSync(lock, JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), label: 'scour fix 9 on b' }));
    const said: string[] = [];
    let waiters: string[] = [];
    const closing = gatherRiders(cfg, 'a', {
      waitMs: 0, pollMs: 5,
      say: (l: string) => {
        said.push(l);
        waiters = readdirSync(`${lock}.waiting`);
        setTimeout(() => rmSync(lock, { force: true }), 20);
      },
    });
    expect(await closing).toEqual([]);
    expect(said).toEqual(['train: waiting for the merge lock, held by scour fix 9 on b']);
    // Announced while it waits, so a red holder lends it the lock, and taken down after.
    expect(waiters).toEqual([`${process.pid}.json`]);
    expect(readdirSync(`${lock}.waiting`)).toEqual([]);
  });

  it('as leader, stays boarding while another landing combines, saying so once, and closes once it is done', async () => {
    const cfg = cfgIn();
    await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' });
    let polls = 0;
    const said: string[] = [];
    const riders = await gatherRiders(cfg, 'a', { waitMs: 0, pollMs: 5, say: (l: string) => said.push(l), combining: () => (++polls < 4 ? ['b'] : []) });
    expect(riders).toEqual([]);
    expect(polls).toBe(4);
    expect(said).toEqual(["train: waiting for b's landing to finish combining"]);
    expect(trainOf(cfg).open).toBe(false);
  });

  /** A train `otherLeader` opened whose leader already posted `result` for area `b`. */
  const postedFor = (cfg: { state: string }, result: object) => {
    otherLeader(cfg);
    writeFileSync(join(cfg.state, 'scour', `landing-results-${process.ppid}.json`), JSON.stringify({ results: { b: result } }));
  };
  const rider = { area: 'b', branch: 'scour2-b-b1', tip: 'abc' };
  /** Closes the ridden train, as its leader does on posting results. */
  const closing = (cfg: { state: string }, calls: string[]) => () => {
    calls.push('restore');
    writeFileSync(trainFile(cfg), JSON.stringify({ ...JSON.parse(readFileSync(trainFile(cfg), 'utf8')), open: false }));
  };

  it('a rider its leader did not land boards the next train, leading it when none is open', async () => {
    const cfg = cfgIn();
    postedFor(cfg, { landed: false, report: 'red: batch kept' });
    const calls: string[] = [];
    const said: string[] = [];
    const seat = await boardTrain(cfg, rider, { pollMs: 5, say: (l: string) => said.push(l), restore: closing(cfg, calls) });
    expect(seat).toEqual({ led: true, rode: true });
    expect(calls).toEqual(['restore']);
    expect(trainOf(cfg)).toMatchObject({ pid: process.pid, open: true, leader: { area: 'b' } });
    expect(said.at(-1)).toContain('boarding the next train');
  });

  it('a rider out of reboards lands alone, and one its leader landed is done', async () => {
    const cfg = cfgIn();
    postedFor(cfg, { landed: false, report: 'red: batch kept' });
    expect(await boardTrain(cfg, rider, { pollMs: 5, say: () => {}, restore: closing(cfg, []), reboards: 0 })).toEqual({ alone: true, rode: true });
    const green = cfgIn();
    postedFor(green, { landed: true, report: 'main fast-forwarded to abc' });
    expect((await boardTrain(green, rider, { pollMs: 5, say: () => {} })).landed).toContain('main fast-forwarded to abc');
  });

  it('as leader, keeps boarding while it waits for the fleet, and lands a run that joins meanwhile', async () => {
    const cfg = cfgIn();
    await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' });
    const fleet = async () => {
      const train = JSON.parse(readFileSync(trainFile(cfg), 'utf8'));
      expect(train.open).toBe(true);
      writeFileSync(trainFile(cfg), JSON.stringify({ ...train, riders: [{ area: 'b', branch: 'scour2-b-b1', tip: 'abc' }] }));
    };
    const riders = await gatherRiders(cfg, 'a', { waitMs: 0, pollMs: 5, say: () => {}, fleet });
    expect(riders.map((r: { area: string }) => r.area)).toEqual(['b']);
    expect(trainOf(cfg).open).toBe(false);
  });

  it('as leader, frees a gate it took while boarding once another landing combines, since that one takes the gate next', async () => {
    const cfg = cfgIn();
    await openTrain(cfg, { area: 'a', branch: 'scour1-a-b1' });
    const freed: string[] = [];
    let combines = false;
    let polls = 0;
    const fleet = async () => {
      handFleetToGate(() => freed.push('gate'));
      combines = true;
    };
    const combining = () => (combines && ++polls < 3 ? ['b'] : []);
    await gatherRiders(cfg, 'a', { waitMs: 0, pollMs: 5, say: () => {}, fleet, combining });
    expect(polls).toBe(3);
    expect(freed).toEqual(['gate']);
  });

  /** Area `b`'s fix run 74, its one batch verifying on the fleet as `weasel-verify-abc`. */
  const verifyingRun = (cfg: { state: string }) => {
    const dir = join(cfg.state, 'scour', 'b');
    const job = join(cfg.state, 'scour', 'fix-74', 'jobs', 'b~b1');
    mkdirSync(dir, { recursive: true });
    mkdirSync(job, { recursive: true });
    writeFileSync(join(dir, 'lock'), JSON.stringify({ pid: process.pid, at: new Date(Date.now() - 1000).toISOString(), saturate: 'b', does: 'fix', max: 1, jobs: 'fix-74' }));
    writeFileSync(join(job, 'fix.log'), "skulkr: verifying the fixer's commits\nskulkr: on the fleet as weasel-verify-abc\n");
  };
  const at = (minAgo: number) => new Date(Date.now() - minAgo * 60_000).toISOString();
  const done = (min: number) => ({ task: `weasel-verify-${min}`, state: 'exited', started: at(min + 1), finished: at(1) });

  it('estimates a verifying run by the median finished verify less its time so far, and knows none with too few', () => {
    const cfg = cfgIn();
    verifyingRun(cfg);
    expect(verifySecondsIn([done(4), done(5), done(6)])).toBe(300);
    expect(verifySecondsIn([done(4), done(5)])).toBeNull();
    const running = { task: 'weasel-verify-abc', state: 'running', started: at(2) };
    expect(Math.round(etasOf(cfg, ['b'], [done(4), done(5), done(6), running]).b)).toBe(180);
    expect(etasOf(cfg, ['b'], [done(4), done(5), running]).b).toBeNull();
  });

  it('as leader, does not wait for a run due after its wait is up, and says so', async () => {
    const cfg = cfgIn();
    verifyingRun(cfg);
    const said: string[] = [];
    const jobs = () => [done(10), done(11), done(12), { task: 'weasel-verify-abc', state: 'running', started: at(1) }];
    const started = Date.now();
    expect(await gatherRiders(cfg, 'a', { waitMs: 180_000, pollMs: 5, say: (l: string) => said.push(l), jobs })).toEqual([]);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(said.join('\n')).toMatch(/not waiting for b \(due in ~10 min\)/);
  });

  it('counts a --land run as landing soon until its record reaches its train', () => {
    const cfg = cfgIn();
    const dir = join(cfg.state, 'scour', 'b');
    mkdirSync(dir, { recursive: true });
    mkdirSync(join(cfg.state, 'scour', 'fix-74'), { recursive: true });
    const at = new Date(Date.now() - 1000).toISOString();
    writeFileSync(join(dir, 'lock'), JSON.stringify({ pid: process.pid, at, saturate: 'b', does: 'fix', max: 1, jobs: 'fix-74', landing: true }));
    const stage = (s: string) => writeFileSync(join(cfg.state, 'scour', 'fix-74', 'record.json'), JSON.stringify({ run: 74, area: 'b', batches: [], stage: s }));
    // A run landing again still holds the stage its last landing ended at.
    stage('ended');
    expect(soonToLandIn(cfg, 'a')).toEqual(['b']);
    expect(soonToLandIn(cfg, 'a', ['b'])).toEqual([]);
    stage('verifying');
    expect(soonToLandIn(cfg, 'a')).toEqual(['b']);
    stage('boarding');
    expect(soonToLandIn(cfg, 'a')).toEqual([]);
  });

  it('counts a fix run as landing once every batch is back, or as a --land run', () => {
    const cfg = cfgIn();
    const dir = join(cfg.state, 'scour', 'b');
    mkdirSync(join(cfg.state, 'scour', 'fix-74'), { recursive: true });
    mkdirSync(dir, { recursive: true });
    const lock = (extra = {}) => writeFileSync(join(dir, 'lock'), JSON.stringify({ pid: process.pid, at: new Date(Date.now() - 1000).toISOString(), saturate: 'b', does: 'fix', max: 2, jobs: 'fix-74', ...extra }));
    const record = (n: number) => writeFileSync(join(cfg.state, 'scour', 'fix-74', 'record.json'), JSON.stringify({ batches: Array.from({ length: n }, () => ({})) }));
    lock();
    record(1);
    expect(isLanding(cfg, 'b')).toBe(false);
    record(2);
    expect(isLanding(cfg, 'b')).toBe(true);
    record(0);
    lock({ landing: true });
    expect(isLanding(cfg, 'b')).toBe(true);
    expect(isLanding(cfg, 'c')).toBe(false);
  });
});
