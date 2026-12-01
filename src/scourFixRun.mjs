/**
 * The fix queue's cut (docs/scour.md "Fix queue"): the queued areas above it, which the fix drain runs, kept in
 * `<state>/scour/fix-run.json`, and the drain `skulkr scour queue run` starts when none is live, its pid in
 * `fix-drain.json`. Below the cut, areas wait and nothing takes them. The delve queue's cut keeps its drain's pid the same
 * way, as kind `delve` (`scourDelveCut.mjs`).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scourStateDirOf } from './scourPaths.mjs';

const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

const runFileOf = (cfg) => join(scourStateDirOf(cfg), 'fix-run.json');
const drainFileOf = (cfg, kind) => join(scourStateDirOf(cfg), `${kind}-drain.json`);

export const writeJson = (path, value) => {
  const tmp = `${path}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value)}\n`);
  renameSync(tmp, path);
};

/** The areas above the cut, first to start first. */
export const fixRunOf = (cfg) => {
  try {
    const ids = JSON.parse(readFileSync(runFileOf(cfg), 'utf8'));
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
};

/** Sets the areas above the cut. */
export const writeFixRun = (cfg, ids) => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  writeJson(runFileOf(cfg), [...new Set(ids)]);
};

/** Queue rows (`fixQueueIn`'s queued ones) with those above the cut first, in its order, each marked `run`. */
export const withRunFirst = (rows, run) => {
  const at = new Map(run.map((id, i) => [id, i]));
  const above = rows.filter((r) => at.has(r.area)).sort((a, b) => at.get(a.area) - at.get(b.area)).map((r) => ({ ...r, run: true }));
  return [...above, ...rows.filter((r) => !at.has(r.area))];
};

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

/** The live drain's pid, or null; `kind` is `fix` or `delve`. */
export const liveDrainOf = (cfg, kind = 'fix') => {
  try {
    const { pid } = JSON.parse(readFileSync(drainFileOf(cfg, kind), 'utf8'));
    return Number.isInteger(pid) && alive(pid) ? pid : null;
  } catch { return null; }
};

/** Records this process as the live drain; answers a release for its end. */
export const holdDrain = (cfg, kind = 'fix') => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  writeJson(drainFileOf(cfg, kind), { pid: process.pid, at: new Date().toISOString() });
  return () => {
    try {
      if (JSON.parse(readFileSync(drainFileOf(cfg, kind), 'utf8')).pid === process.pid) rmSync(drainFileOf(cfg, kind));
    } catch { /* already gone */ }
  };
};

/** Starts `skulkr scour fix --queue` detached, logging to `<state>/scour/fix-drain.log`, unless a drain is live;
 *  answers its pid, or the live one's. */
export const startDrain = (cfg, root, lanes) => startDrainOf(cfg, root, 'fix', ['fix', '--queue', ...(lanes ? ['--lanes', String(lanes)] : [])]);

/** Starts `skulkr scour <argv…>` detached as the `kind` drain, logging to `<state>/scour/<kind>-drain.log`, unless one
 *  is live; answers its pid, or the live one's. */
export const startDrainOf = (cfg, root, kind, argv) => {
  const live = liveDrainOf(cfg, kind);
  if (live) return { pid: live, started: false };
  if (!cfg.file) throw new Error(`the ${kind} drain starts with --config, and this config has no file`);
  const out = openSync(join(scourStateDirOf(cfg), `${kind}-drain.log`), 'a');
  const child = spawn(process.execPath, [BIN, 'scour', ...argv, '--config', cfg.file], { cwd: root, detached: true, stdio: ['ignore', out, out] });
  child.unref();
  return { pid: child.pid, started: true };
};
