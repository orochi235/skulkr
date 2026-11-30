/**
 * The landing train (docs/scour.md "Landing train"): fix runs that reach their landing within minutes of each other land
 * in one batch, gated once. The first to land opens `<state>/scour/landing-train.json` and waits, up to
 * `saturate.landWait` seconds, while another live fix run is verifying its last batch or is a `--land` run on its way, and then for the merge lock; a
 * run that reaches its landing while the train is open adds its branch to it and waits for the leader's result.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './after.mjs';
import { liveScourOf } from './delveLive.mjs';
import { heldAlive, leaseAt, waitForLease } from './lease.mjs';
import { mergeLock } from './runs.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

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

/** How many batches fix run `run` has back, by its record. */
const batchesBackOf = (cfg, run) => {
  try { return JSON.parse(readFileSync(join(scourStateDirOf(cfg), `fix-${run}`, 'record.json'), 'utf8')).batches.length; } catch { return 0; }
};

/** Whether `area`'s live fix run is past fixing, every batch back or a `--land` run, so only its landing is left. */
export const isLanding = (cfg, area) => {
  const live = liveScourOf(cfg, area, 0);
  if (live?.does !== 'fix' || !live.run) return false;
  return live.landing || (Number.isInteger(live.max) && batchesBackOf(cfg, live.run) >= live.max);
};

/** The areas other than `self` and `riders` whose live fix run `landsSoon`, or is a `--land` run whose log has not yet
 *  reached its landing (a `train:` or `land:` line), since it goes straight there. */
export const soonToLandIn = (cfg, self, riders = []) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => id !== self && !riders.includes(id)).filter((id) => {
    const live = liveScourOf(cfg, id, 0);
    if (live?.does !== 'fix' || !live.run) return false;
    if (live.landing) return !(liveScourOf(cfg, id, 50)?.log ?? []).some((l) => /^\S+ (train|land):/.test(l));
    return landsSoon({ max: live.max, done: batchesBackOf(cfg, live.run), steps: live.jobs.map((j) => j.step ?? '') });
  });
};

/**
 * Adds `rider` (`{ area, branch, tip, run }`) to an open train led by another process. Answers whether it joined.
 */
export const joinTrain = (cfg, rider) => withTrainLock(cfg, (train) => {
  if (!train?.open || train.pid === process.pid) return false;
  writeTrain(cfg, { ...train, riders: [...train.riders, { ...rider, pid: process.pid }] });
  return true;
});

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

/** Records each rider's result (`{ [area]: { landed, report } }`) on this process's train, and ends it. */
export const postResults = (cfg, results) => withTrainLock(cfg, (train) => {
  if (train?.pid !== process.pid) return;
  writeTrain(cfg, { ...train, open: false, results, done: new Date().toISOString() });
});

/** Takes down this process's train, if it is still on disk. */
export const dropTrain = (cfg) => {
  try {
    if (JSON.parse(readFileSync(trainFileOf(cfg), 'utf8')).pid === process.pid) rmSync(trainFileOf(cfg), { force: true });
  } catch { /* none */ }
};

/** Waits for the result the leader posts for `area`; null when the leader dies or the train is replaced first. */
export const awaitResult = async (cfg, area, leaderPid, { pollMs = 15_000 } = {}) => {
  for (;;) {
    let train = null;
    try { train = JSON.parse(readFileSync(trainFileOf(cfg), 'utf8')); } catch { /* gone */ }
    if (train?.pid !== leaderPid) return null;
    if (train.results?.[area]) return train.results[area];
    if (!heldAlive(train)) return null;
    await sleep(pollMs);
  }
};

/**
 * As the train's leader: waits while another fix run lands soon (`soonToLandIn`), up to `waitMs`, then until the merge
 * lock is free, and closes the train. Answers the riders that joined.
 */
export const gatherRiders = async (cfg, area, { waitMs, pollMs = 15_000, say }) => {
  const until = Date.now() + waitMs;
  let told = false;
  for (;;) {
    const riders = (trainOf(cfg)?.riders ?? []).map((r) => r.area);
    const soon = soonToLandIn(cfg, area, riders);
    if (!soon.length || Date.now() >= until) break;
    if (!told) say(`train: waiting up to ${Math.round(waitMs / 1000)}s for ${soon.join(', ')} to reach ${soon.length === 1 ? 'its' : 'their'} landing`);
    told = true;
    await sleep(pollMs);
  }
  while (heldAlive(leaseAt(mergeLock(cfg.state)))) await sleep(pollMs);
  return closeTrain(cfg);
};

