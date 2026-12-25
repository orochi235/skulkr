/**
 * A queue's cut (docs/scour.md "Queues"): a drain runs the items above it, and nothing takes those below. Each queue is a
 * kind (`fix`, `delve`, `split`, `triage`); its cut is kept in `<state>/scour/<kind>-run.json` and its live drain's pid in
 * `<kind>-drain.json`. `drainCut` is every drain's loop; each queue says what it takes next and how it starts one.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { heldAlive } from './lease.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { nodeBin } from './nodeBin.mjs';
import { DRAIN_ENV, accountArgsOf } from './account.mjs';

export const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

/** The queues a cut splits. */
export const QUEUE_KINDS = ['fix', 'delve', 'split', 'triage'];

const cutFileOf = (cfg, kind) => join(scourStateDirOf(cfg), `${kind}-run.json`);
const drainFileOf = (cfg, kind) => join(scourStateDirOf(cfg), `${kind}-drain.json`);

export const writeJson = (path, value) => {
  const tmp = `${path}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value)}\n`);
  renameSync(tmp, path);
};

/** The items above queue `kind`'s cut, first to start first. */
export const cutOf = (cfg, kind) => {
  try {
    const ids = JSON.parse(readFileSync(cutFileOf(cfg, kind), 'utf8'));
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
};

/** Sets the items above queue `kind`'s cut. */
export const writeCut = (cfg, kind, ids) => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  writeJson(cutFileOf(cfg, kind), [...new Set(ids)]);
};

/** Queue rows with those above the cut (`run`, ids) first, in its order, each marked `run`; `key` names a row's id. */
export const withRunFirst = (rows, run, key = 'area') => {
  const at = new Map(run.map((id, i) => [id, i]));
  const above = rows.filter((r) => at.has(r[key])).sort((a, b) => at.get(a[key]) - at.get(b[key])).map((r) => ({ ...r, run: true }));
  return [...above, ...rows.filter((r) => !at.has(r[key]))];
};

/** Queue `kind`'s live drain's pid, or null: alive as a lease's holder is ({@link heldAlive}), so a pid reused since
 *  a reboot is not it. */
export const liveDrainOf = (cfg, kind) => {
  try {
    const record = JSON.parse(readFileSync(drainFileOf(cfg, kind), 'utf8'));
    return Number.isInteger(record.pid) && heldAlive(record) ? record.pid : null;
  } catch { return null; }
};

/** Records this process as queue `kind`'s live drain; answers a release for its end. Refuses while another is live,
 *  whose record a second drain would otherwise take, leaving the first running unrecorded. */
export const holdDrain = (cfg, kind) => {
  const live = liveDrainOf(cfg, kind);
  if (live !== null && live !== process.pid) throw new Error(`a ${kind} drain is already running (pid ${live})`);
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  writeJson(drainFileOf(cfg, kind), { pid: process.pid, at: new Date().toISOString() });
  return () => {
    try {
      if (JSON.parse(readFileSync(drainFileOf(cfg, kind), 'utf8')).pid === process.pid) rmSync(drainFileOf(cfg, kind));
    } catch { /* already gone */ }
  };
};

/** Starts `skulkr scour <argv…>` detached as queue `kind`'s drain, logging to `<state>/scour/<kind>-drain.log`, unless
 *  one is live; answers its pid, or the live one's. */
export const startDrainOf = (cfg, root, kind, argv) => {
  const live = liveDrainOf(cfg, kind);
  if (live) return { pid: live, started: false };
  if (!cfg.file) throw new Error(`the ${kind} drain starts with --config, and this config has no file`);
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const out = openSync(join(scourStateDirOf(cfg), `${kind}-drain.log`), 'a');
  const child = spawn(nodeBin(), [BIN, 'scour', ...argv, '--config', cfg.file], { cwd: root, detached: true, stdio: ['ignore', out, out] });
  child.unref();
  return { pid: child.pid, started: true };
};

/** Starts `skulkr scour <argv…> --config <file>` detached for one of a drain's items, its output in `log`, on the drain's
 *  `--account` where it has one; answers the child. */
export const spawnScour = (cfg, root, argv, log) => {
  const out = openSync(log, 'w');
  const child = spawn(nodeBin(), [BIN, 'scour', ...argv, ...accountArgsOf(cfg), '--config', cfg.file], { cwd: root, detached: true, stdio: ['ignore', out, out], env: { ...process.env, [DRAIN_ENV]: '1' } });
  child.unref();
  return child;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** How many starts in a row may die before their lease before a drain stops. */
const START_TRIES = 2;

/** The last lines of a dead job's log, as a clause, since its next start overwrites the log. */
const tailOf = (log) => {
  try {
    const lines = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).slice(-3);
    return lines.length ? `: ${lines.join(' / ').slice(0, 400)}` : '';
  } catch { return ''; }
};

/** How long a wake waits for the rest of a burst of writes (a cut and its queue), so the burst costs one check. */
export const WAKE_DEBOUNCE_MS = 300;

/** `say` with each line led by the time, so a drain's log shows how long each pickup took. */
export const withStamps = (say) => (line) => say(`${new Date().toISOString()} ${line}`);

/**
 * A drain's sleep that ends early, after {@link WAKE_DEBOUNCE_MS}, once a file in `watches` (`{ dir, names }`) changes
 * or `wake()` is called; a change while awake ends the next sleep at once. A directory it cannot watch is left to the
 * poll. `close()` stops watching.
 */
export const createWaker = (watches, debounceMs = WAKE_DEBOUNCE_MS) => {
  let ring = null;
  let rung = false;
  const wake = () => {
    rung = true;
    ring?.();
  };
  const watchers = watches.flatMap(({ dir, names }) => {
    try {
      const w = watch(dir, (_, file) => { if (file && names.includes(String(file))) wake(); });
      w.on('error', () => {});
      return [w];
    } catch { return []; }
  });
  const sleepFor = (ms) => new Promise((resolve) => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      ring = null;
      rung = false;
      resolve();
    };
    ring = () => {
      clearTimeout(timer);
      ring = null;
      timer = setTimeout(done, debounceMs);
    };
    if (rung) ring();
    else timer = setTimeout(done, ms);
  });
  return { sleepFor, wake, close: () => { for (const w of watchers) w.close(); } };
};

/** What wakes queue `kind`'s drain: its cut, the fix queue and bumps, and the lanes' `limits.json`. */
const wakesOf = (cfg, kind) => [
  { dir: scourStateDirOf(cfg), names: [`${kind}-run.json`, 'fix-queue.json', 'bumps.json', 'pause.json'] },
  { dir: cfg.state, names: ['limits.json'] },
];

/** Whether a started job's process has ended. A job stopped by a signal re-raises it (`scourTeardown.mjs`), and Node
 *  leaves `exitCode` null for a child a signal ended, so the signal counts too. */
const endedOf = (child) => child.exitCode !== null || (child.signalCode ?? null) !== null;

/**
 * Queue `kind`'s drain: whenever fewer than `lanes()` of its jobs are busy, it takes the item `pick` names of those above
 * the cut (`above()`, which may prune the cut first), and `start`s it, which takes it off the queue and answers its child
 * process (`{ exitCode, signalCode? }`, both null while it runs). It waits for a started job's lease (`live()` naming it) before counting
 * lanes again; one that exits failing before then goes back (`putBack`) to be tried again after a poll, and a second such death in a
 * row stops the drain. It ends once nothing is above
 * the cut and its own jobs are done. With `refill()` false it starts none past its first `lanes()`, and ends with its last.
 * While `paused()` it starts none (`scourPause.mjs`) and does not end with its cut still full.
 * It passes over an item `heldBy()` gives a reason for, its account being near a limit (`quotaGate.mjs`), leaving it in the cut.
 * Before each burst of starts (the first start after a wait) it awaits `prepare()` once, then picks again.
 * It checks every `pollMs`, and sooner once its cut, the queue, the bumps, the pause or the lanes change, or one of its jobs ends.
 * @param {{ above: () => string[], live: () => string[], start: (id: string) => Promise<{ exitCode: number | null }>,
 *   putBack: (id: string) => void, pick?: (above: string[], live: string[]) => string | undefined,
 *   busy?: (live: string[]) => number, paused?: () => boolean, heldBy?: () => (id: string) => string | null, reap?: (id: string, child: { exitCode: number | null }) => void, tick?: () => void, prepare?: () => Promise<unknown>,
 *   lanes: () => number, refill: () => boolean, say: (line: string) => void, label: string, logOf: (id: string) => string,
 *   pollMs?: number, waker?: { sleepFor: (ms: number) => Promise<void>, wake: () => void, close: () => void } }} opts
 */
export const drainCut = async (cfg, kind, { above, live, start, putBack, pick = (ids, busyIds) => ids.find((id) => !busyIds.includes(id)), busy = (ids) => ids.length, paused = () => false, heldBy = /** @type {() => (id: string) => string | null} */ (() => () => null), reap = () => {}, tick = () => {}, prepare = async () => {}, lanes, refill, say, label, logOf, pollMs = 30_000, waker = createWaker(wakesOf(cfg, kind)) }) => {
  const mine = new Map();
  let started = 0;
  let held = false;
  let quotaHeld = false;
  let deaths = 0;
  const release = holdDrain(cfg, kind);
  // `prepare` runs once before each burst of starts, not before every start: the delve drain's split and carry scans
  // took 25–65 s each, so filling three lanes took minutes while short delves emptied them as fast.
  let prepared = false;
  const nap = (ms) => { prepared = false; return waker.sleepFor(ms); };
  try {
    for (;;) {
      tick();
      const now = live();
      for (const [id, child] of mine) {
        if (!endedOf(child) || now.includes(id)) continue;
        mine.delete(id);
        reap(id, child);
      }
      const ids = above();
      if (ids.length === 0 && mine.size === 0) return;
      // Refills off: past its first lanes it starts none, so a job that ends is not replaced, and it ends with its last.
      if (!refill() && started >= lanes()) {
        if (mine.size === 0) return;
        await nap(pollMs);
        continue;
      }
      if (paused() !== held) {
        held = !held;
        say(`${label}: ${held ? 'paused; starting none until `skulkr scour pause --clear`' : 'resumed'}`);
      }
      const why = heldBy();
      const free = ids.filter((x) => !why(x));
      const id = !held && busy(now) < lanes() ? pick(free, now) : undefined;
      // Said once it is what keeps the drain from starting any, and once nothing is held any longer.
      if (free.length === ids.length ? quotaHeld : id === undefined && !held && !quotaHeld && busy(now) < lanes()) {
        quotaHeld = !quotaHeld;
        say(`${label}: ${quotaHeld ? `held, ${ids.map(why).find(Boolean)}` : 'resumed'}`);
      }
      if (id === undefined) {
        await nap(pollMs);
        continue;
      }
      if (!prepared) {
        prepared = true;
        await prepare();
        // What it did (a split, a carry) may have changed the cut and the areas held: pick again.
        continue;
      }
      const child = await start(id);
      if (!child) continue;
      mine.set(id, child);
      started += 1;
      // A job ending frees its lane: the drain checks again then rather than at its next poll.
      child.once?.('exit', waker.wake);
      // Its lease takes a moment; wait for it before counting lanes again.
      for (let i = 0; i < 20 && !live().includes(id) && !endedOf(child); i++) await nap(1000);
      // Dead before its lease, the job never started: it goes back where it was and is tried again after a poll, a
      // passing cause (a lock a split held) clearing by then. A second death in a row stops the drain rather than
      // emptying the queue into a launcher that cannot run (a node binary an upgrade removed).
      if (endedOf(child) && child.exitCode !== 0 && !live().includes(id)) {
        mine.delete(id);
        putBack(id);
        deaths += 1;
        const why = `${id}'s job died before it started (exit ${child.exitCode ?? child.signalCode})${tailOf(logOf(id))}`;
        if (deaths >= START_TRIES) {
          say(`${label}: ${why}; put it back and stopped; see ${logOf(id)}`);
          throw new Error(`the ${kind} job of ${id} died before it started; see ${logOf(id)}`);
        }
        say(`${label}: ${why}; put it back, trying again in ${Math.round(pollMs / 1000)}s`);
        // A plain timer: the put-back rewrites the cut, which would ring the waker at once.
        await sleep(pollMs);
      } else deaths = 0;
    }
  } finally {
    waker.close();
    release();
  }
};
