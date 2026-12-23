/**
 * The landing train (docs/scour.md "Landing train"): fix runs that reach their landing within minutes of each other land
 * in one batch, gated once. The first to land opens `<state>/scour/landing-train.json` and waits, up to
 * `saturate.landWait` seconds, while another live fix run is verifying its last batch and due within that (`etasOf`) or is a `--land` run on its way, and then for the merge lock; a
 * run that reaches its landing while the train is open adds its branch to it and waits for the leader's result.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './after.mjs';
import { liveScourOf } from './delveLive.mjs';
import { announceWait, heldAlive, leaseAt, waitForLease } from './lease.mjs';
import { mergeLock } from './runs.mjs';
import { freeHandedFleet } from './fleet.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { LANDING_STAGES, areaOf, stageOfRun } from './fixRun.mjs';

const trainFileOf = (cfg) => join(scourStateDirOf(cfg), 'landing-train.json');
const trainLockOf = (cfg) => join(scourStateDirOf(cfg), 'landing-train.lock');

/** The train on disk, or null when none is, or its leader has died. */
export const trainOf = (cfg) => {
  try {
    const train = JSON.parse(readFileSync(trainFileOf(cfg), 'utf8'));
    return heldAlive(train) ? train : null;
  } catch { return null; }
};

const writeTrain = (cfg, train) => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const tmp = `${trainFileOf(cfg)}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(train, null, 1)}\n`);
  renameSync(tmp, trainFileOf(cfg));
};

/** Runs `edit(train)` holding the train's lock, so a join never races the leader's close. */
const withTrainLock = async (cfg, edit) => {
  const release = await waitForLease(trainLockOf(cfg), {}, { pollMs: 200 });
  try { return edit(trainOf(cfg)); } finally { release(); }
};

/** Whether a live fix run will reach its landing soon: its last batch's job is verifying, every batch before it back. */
export const landsSoon = ({ max, done, steps }) => Number.isInteger(max) && done === max - 1 && steps.includes('verify');

/** How many of area `area`'s batches the fix run in `runDir` has back, by its record. */
const batchesBackOf = (runDir, area) => {
  try { return areaOf(JSON.parse(readFileSync(join(runDir, 'record.json'), 'utf8')), area)?.batches.length ?? 0; } catch { return 0; }
};

/** Whether `area`'s live fix run is past fixing, every batch back or a `--land` run, so only its landing is left. */
export const isLanding = (cfg, area) => {
  const live = liveScourOf(cfg, area, 0);
  if (live?.does !== 'fix' || !live.run) return false;
  return live.landing || (Number.isInteger(live.max) && batchesBackOf(live.runDir, area) >= live.max);
};

/** The areas other than `self` and `riders` whose live fix run `landsSoon`, or is a `--land` run whose record has not yet
 *  reached its landing's train (`boarding` or past), since it goes straight there. */
export const soonToLandIn = (cfg, self, riders = []) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => id !== self && !riders.includes(id)).filter((id) => {
    const live = liveScourOf(cfg, id, 0);
    if (live?.does !== 'fix' || !live.run) return false;
    if (live.landing) return !LANDING_STAGES.slice(LANDING_STAGES.indexOf('boarding')).includes(stageOfRun(cfg, live.run));
    return landsSoon({ max: live.max, done: batchesBackOf(live.runDir, id), steps: live.jobs.map((j) => j.step ?? '') });
  });
};

/** The median seconds a finished verify took in `jobs` (a runner's `jobs()`: `{ task, state, started, finished? }`);
 *  null with fewer than three. */
export const verifySecondsIn = (jobs) => {
  const s = jobs.filter((j) => /-verify-/.test(j.task ?? '') && j.finished && j.state !== 'running')
    .map((j) => (Date.parse(j.finished) - Date.parse(j.started)) / 1000).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  return s.length >= 3 ? s[Math.floor(s.length / 2)] : null;
};

/**
 * Seconds until each of `areas` (`soonToLandIn`'s) reaches its landing, by area: 0 for a `--land` run; for one whose
 * verify is on the fleet, the median finished verify in `jobs` less its time so far, at least 30; null where unknown (a
 * verify off the fleet, or too few finished to go by).
 */
export const etasOf = (cfg, areas, jobs, now = Date.now()) => {
  const median = verifySecondsIn(jobs);
  return Object.fromEntries(areas.map((id) => {
    const live = liveScourOf(cfg, id, 0);
    if (live?.landing) return [id, 0];
    const task = live?.jobs?.find((j) => j.step === 'verify' && /-verify-/.test(j.fleet ?? ''))?.fleet ?? null;
    const job = task ? jobs.findLast((j) => j.task === task && j.state === 'running') : null;
    if (!job || median === null) return [id, null];
    return [id, Math.max(30, median - (now - Date.parse(job.started)) / 1000)];
  }));
};

/**
 * Adds `rider` (`{ area, branch, tip, run, lanes? }`) to an open train led by another process; `lanes`, a guided group's
 * other areas on its branch (`{ area, branch }`), land in the leader's batch with it. Answers whether it joined.
 */
export const joinTrain = (cfg, rider) => withTrainLock(cfg, (train) => {
  if (!train?.open || train.pid === process.pid) return false;
  writeTrain(cfg, { ...train, riders: [...train.riders, { ...rider, pid: process.pid }] });
  return true;
});

/**
 * Puts `rider` (`joinTrain`'s) on a landing train: rides an open one, or opens one this process leads. A ride that does
 * not land it (the leader's batch left it out, went red, or died) calls `restore` and boards the next train, up to
 * `reboards` times, before landing alone; each such landing used to gate alone even when others waited behind the same
 * merge lock (2026-12-16, Mike: "if several branches are waiting on the fleet for a merge, batch them into one run").
 * Answers `{ landed: report }` when a ride landed it, `{ led: true }` when it now leads an open train, or
 * `{ alone: true }`; `rode` says whether it rode a train first, so `fixRunsIn` must be read again.
 */
export const boardTrain = async (cfg, rider, { pollMs, say, restore = () => {}, onBoard = () => {}, reboards = 1 }) => {
  let rode = false;
  for (let tries = 0; tries < 5; tries++) {
    const leader = trainOf(cfg);
    if (leader && await joinTrain(cfg, rider)) {
      onBoard();
      rode = true;
      say(`train: ${rider.branch} joins ${leader.leader.area}'s landing (pid ${leader.pid})`);
      const result = await awaitResult(cfg, rider.area, leader, { pollMs });
      if (result?.landed) return { landed: `landed with ${leader.leader.area}: ${result.report}`, rode };
      const why = result ? `not landed with ${leader.leader.area} (${result.report})` : `${leader.leader.area}'s landing ended with no result`;
      restore();
      if (reboards-- > 0) {
        say(`train: ${why}; boarding the next train`);
        continue;
      }
      say(`train: ${why}; landing alone`);
      return { alone: true, rode };
    }
    // A train another process opened between the look and the open is joined on the next pass.
    if (await openTrain(cfg, { area: rider.area, branch: rider.branch })) return { led: true, rode };
  }
  return { alone: true, rode };
};

/** The lanes `riders` land in a leader's batch: each rider's own, then its group's other areas'. */
export const lanesOfRiders = (riders) => riders.flatMap((r) => [{ area: r.area, branch: r.branch }, ...(r.lanes ?? [])]);

/** Opens a train led by this process for `leader` (`{ area, branch, run }`); false when a live one is open already. */
export const openTrain = (cfg, leader) => withTrainLock(cfg, (train) => {
  if (train?.open) return false;
  writeTrain(cfg, { pid: process.pid, at: new Date().toISOString(), open: true, leader, riders: [], results: {} });
  return true;
});

/** Closes this process's train to joiners. Answers its riders. */
export const closeTrain = (cfg) => withTrainLock(cfg, (train) => {
  if (train?.pid !== process.pid) return [];
  writeTrain(cfg, { ...train, open: false });
  return train.riders;
});

/** Where a leader posts its riders' results: a file of its own, which a later train cannot overwrite. */
const resultsFileOf = (cfg, pid) => join(scourStateDirOf(cfg), `landing-results-${pid}.json`);

/** Records each rider's result (`{ [area]: { landed, report } }`) for this process's riders, and ends its train. Results
 *  files older than a day go, so they stay bounded. */
export const postResults = (cfg, results) => {
  const dir = scourStateDirOf(cfg);
  for (const f of readdirSync(dir).filter((x) => /^landing-results-\d+\.json$/.test(x))) {
    try { if (Date.now() - statSync(join(dir, f)).mtimeMs > 86_400_000) rmSync(join(dir, f), { force: true }); } catch { /* gone */ }
  }
  writeFileSync(resultsFileOf(cfg, process.pid), `${JSON.stringify({ results, done: new Date().toISOString() })}\n`);
  return withTrainLock(cfg, (train) => {
    if (train?.pid !== process.pid) return;
    writeTrain(cfg, { ...train, open: false, results, done: new Date().toISOString() });
  });
};

/** Takes down this process's train, if it is still on disk. */
export const dropTrain = (cfg) => {
  try {
    if (JSON.parse(readFileSync(trainFileOf(cfg), 'utf8')).pid === process.pid) rmSync(trainFileOf(cfg), { force: true });
  } catch { /* none */ }
};

/** Waits for the result `leader` (the train record it joined: `pid`, `at`) posts for `area`; null once the leader has
 *  died without posting one. A train opened after the leader's closed does not end the wait, and results the same
 *  process posted for a train before this one are not this train's: a leader relanding after a red gate opens its
 *  next train under the same pid, and its riders read the last one's red as their own (2026-12-23). */
export const awaitResult = async (cfg, area, leader, { pollMs = 15_000 } = {}) => {
  const read = () => {
    try {
      const posted = JSON.parse(readFileSync(resultsFileOf(cfg, leader.pid), 'utf8'));
      if (posted.done && leader.at && posted.done < leader.at) return null;
      return posted.results?.[area] ?? null;
    } catch { return null; }
  };
  for (;;) {
    const result = read();
    if (result) return result;
    if (!heldAlive(leader)) return read();
    await sleep(pollMs);
  }
};

/**
 * As the train's leader: waits while another fix run lands soon (`soonToLandIn`) and is due before `waitMs` is up
 * (`etasOf` over `jobs()`, a runner's job listing; one with no estimate counts as due), then until the merge
 * lock is free and no other landing is combining (`combining`, answering those areas), and closes the train. Answers
 * the riders that joined. `skip` names areas landing in the leader's own batch (a guided group's), never waited for.
 * `fleet`, when given, then takes the fleet gate while the train still boards (`handFleetToGate`), so the riders
 * reaching their landing while another tenant's gate runs share this batch rather than each waiting out a gate alone.
 */
export const gatherRiders = async (cfg, area, { waitMs, pollMs = 15_000, say, jobs = () => /** @type {any[]} */ ([]), combining = () => /** @type {string[]} */ ([]), waited = { soon: 0, lock: 0, combining: 0 }, skip = /** @type {string[]} */ ([]), fleet = /** @type {null | (() => Promise<unknown>)} */ (null) }) => {
  const until = Date.now() + waitMs;
  let told = '';
  for (;;) {
    const riders = [...lanesOfRiders(trainOf(cfg)?.riders ?? []).map((l) => l.area), ...skip];
    const near = soonToLandIn(cfg, area, riders);
    const etas = near.length ? etasOf(cfg, near, jobs()) : {};
    const soon = near.filter((id) => etas[id] === null || Date.now() + etas[id] * 1000 <= until);
    const late = near.filter((id) => !soon.includes(id));
    if (!soon.length || Date.now() >= until) {
      if (late.length) say(`train: not waiting for ${late.map((id) => `${id} (due in ~${Math.round(etas[id] / 60)} min)`).join(', ')}`);
      break;
    }
    const line = `train: waiting up to ${Math.round((until - Date.now()) / 1000)}s for ${soon.map((id) => (etas[id] === null ? id : `${id} (due in ~${Math.round(etas[id])}s)`)).join(', ')} to reach ${soon.length === 1 ? 'its' : 'their'} landing`;
    if (!told) say(line);
    told = line;
    const t = Date.now();
    await sleep(pollMs);
    waited.soon += Date.now() - t;
  }
  // Announced as a merge lock waiter, so a red landing repairing under it lends it to the train (README "merge" step).
  const unannounce = announceWait(mergeLock(cfg.state), { label: `${area}'s landing train` });
  try {
    await waitForLockAndCombining(cfg, { pollMs, say, combining, waited });
    if (fleet) {
      const t = Date.now();
      await fleet();
      waited.fleet = (waited.fleet ?? 0) + Date.now() - t;
      // The merge lock again: a round may have taken it while the train waited for the fleet.
      await waitForLockAndCombining(cfg, { pollMs, say, combining, waited });
    }
  } finally {
    unannounce();
  }
  return closeTrain(cfg);
};

const waitForLockAndCombining = async (cfg, { pollMs, say, combining, waited }) => {
  for (let said = ''; ;) {
    const lock = leaseAt(mergeLock(cfg.state));
    const others = combining();
    const why = heldAlive(lock) ? `the merge lock, held by ${lock.label ?? `pid ${lock.pid}`}`
      : others.length ? `${others.join(', ')}'s landing to finish combining` : '';
    if (!why) break;
    // A gate the train took while boarding is never held against the merge lock's holder, or a landing still combining,
    // which takes that lock next and then waits for the gate (weasel's 945 behind 953's train, 2026-12-22).
    freeHandedFleet();
    if (why !== said) say(`train: waiting for ${why}`);
    said = why;
    const t = Date.now();
    await sleep(pollMs);
    waited[heldAlive(lock) ? 'lock' : 'combining'] += Date.now() - t;
  }
};

