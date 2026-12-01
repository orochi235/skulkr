/**
 * A queue's cut (docs/scour.md "Queues"): a drain runs the items above it, and nothing takes those below. Each queue is a
 * kind (`fix`, `delve`, `split`); its cut is kept in `<state>/scour/<kind>-run.json` and its live drain's pid in
 * `<kind>-drain.json`. `drainCut` is every drain's loop; each queue says what it takes next and how it starts one.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scourStateDirOf } from './scourPaths.mjs';

export const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

/** The queues a cut splits. */
export const QUEUE_KINDS = ['fix', 'delve', 'split'];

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

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

/** Queue `kind`'s live drain's pid, or null. */
export const liveDrainOf = (cfg, kind) => {
  try {
    const { pid } = JSON.parse(readFileSync(drainFileOf(cfg, kind), 'utf8'));
    return Number.isInteger(pid) && alive(pid) ? pid : null;
  } catch { return null; }
};

/** Records this process as queue `kind`'s live drain; answers a release for its end. */
export const holdDrain = (cfg, kind) => {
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
  const child = spawn(process.execPath, [BIN, 'scour', ...argv, '--config', cfg.file], { cwd: root, detached: true, stdio: ['ignore', out, out] });
  child.unref();
  return { pid: child.pid, started: true };
};

/** Starts `skulkr scour <argv…> --config <file>` detached for one item, its output in `log`; answers the child. */
export const spawnScour = (cfg, root, argv, log) => {
  const out = openSync(log, 'w');
  const child = spawn(process.execPath, [BIN, 'scour', ...argv, '--config', cfg.file], { cwd: root, detached: true, stdio: ['ignore', out, out] });
  child.unref();
  return child;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Whether a started job's process has ended. A job stopped by a signal re-raises it (`scourTeardown.mjs`), and Node
 *  leaves `exitCode` null for a child a signal ended, so the signal counts too. */
const endedOf = (child) => child.exitCode !== null || (child.signalCode ?? null) !== null;

/**
 * Queue `kind`'s drain: whenever fewer than `lanes()` of its jobs are busy, it takes the item `pick` names of those above
 * the cut (`above()`, which may prune the cut first), and `start`s it, which takes it off the queue and answers its child
 * process (`{ exitCode, signalCode? }`, both null while it runs). It waits for a started job's lease (`live()` naming it) before counting
 * lanes again; one that exits failing before then goes back (`putBack`) and stops the drain. It ends once nothing is above
 * the cut and its own jobs are done. With `refill()` false it starts none past its first `lanes()`, and ends with its last.
 * @param {{ above: () => string[], live: () => string[], start: (id: string) => Promise<{ exitCode: number | null }>,
 *   putBack: (id: string) => void, pick?: (above: string[], live: string[]) => string | undefined,
 *   busy?: (live: string[]) => number, reap?: (id: string, child: { exitCode: number | null }) => void, tick?: () => void,
 *   lanes: () => number, refill: () => boolean, say: (line: string) => void, label: string, logOf: (id: string) => string,
 *   pollMs?: number }} opts
 */
export const drainCut = async (cfg, kind, { above, live, start, putBack, pick = (ids, busyIds) => ids.find((id) => !busyIds.includes(id)), busy = (ids) => ids.length, reap = () => {}, tick = () => {}, lanes, refill, say, label, logOf, pollMs = 30_000 }) => {
  const mine = new Map();
  let started = 0;
  const release = holdDrain(cfg, kind);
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
        await sleep(pollMs);
        continue;
      }
      const id = busy(now) < lanes() ? pick(ids, now) : undefined;
      if (id === undefined) {
        await sleep(pollMs);
        continue;
      }
      const child = await start(id);
      if (!child) continue;
      mine.set(id, child);
      started += 1;
      // Its lease takes a moment; wait for it before counting lanes again.
      for (let i = 0; i < 20 && !live().includes(id) && !endedOf(child); i++) await sleep(1000);
      // Dead before its lease, the job never started: it goes back where it was, and the drain stops rather than
      // emptying the queue into a launcher that cannot run (a node binary an upgrade removed).
      if (endedOf(child) && child.exitCode !== 0 && !live().includes(id)) {
        mine.delete(id);
        putBack(id);
        say(`${label}: ${id}'s job died before it started (exit ${child.exitCode ?? child.signalCode}); put it back and stopped; see ${logOf(id)}`);
        throw new Error(`the ${kind} job of ${id} died before it started; see ${logOf(id)}`);
      }
    }
  } finally { release(); }
};
