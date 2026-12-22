/**
 * Each drain's lanes (docs/scour.md "Lanes"): how many delves and fix runs may be live at once, and whether a drain
 * starts another as one ends. Read again at every check from `<state>/limits.json`, so `skulkr scour lanes` and the
 * dashboard's Runs prefs reach a drain already going; else the config's `saturate.delves` and `saturate.fixLanes`,
 * and refills on. Which sources a delve reviews with is the agents table's (`agentTable.mjs`), not a lane's.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveScourOf } from './delveLive.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

const limitsPathOf = (cfg) => join(cfg.state, 'limits.json');

const limitsOf = (cfg) => {
  try { return JSON.parse(readFileSync(limitsPathOf(cfg), 'utf8')) ?? {}; } catch { return {}; }
};

/** The lanes' keys in `limits.json`, each with its kind. `fixRuns`, since `fix` already counts a round's fixers. */
const LANE_KEYS = { delves: 'count', fixRuns: 'count', triage: 'count', delveRefill: 'flag', fixRefill: 'flag' };

/** `{ delves, fixRuns, triage, delveRefill, fixRefill }`: each from `limits.json` where it holds a good one, else its default.
 *  A count is at least one: every area a drain takes was asked for. */
export const lanesOf = (cfg) => {
  const l = limitsOf(cfg);
  const count = (n, def) => Math.max(1, Number.isInteger(n) && n >= 0 ? n : def);
  return {
    delves: count(l.delves, cfg.saturate.delves),
    fixRuns: count(l.fixRuns, cfg.saturate.fixLanes ?? 1),
    triage: count(l.triage, cfg.saturate.triageLanes ?? 1),
    delveRefill: typeof l.delveRefill === 'boolean' ? l.delveRefill : true,
    fixRefill: typeof l.fixRefill === 'boolean' ? l.fixRefill : true,
  };
};

/** Sets lanes in `limits.json` from `patch`, keeping its other keys; refuses an unknown key or a bad value. */
export const setLanes = (cfg, patch) => {
  for (const [k, v] of Object.entries(patch)) {
    const kind = LANE_KEYS[k];
    if (!kind) throw new Error(`no lane setting ${JSON.stringify(k)}; there are ${Object.keys(LANE_KEYS).join(', ')}`);
    if (kind === 'count' && (!Number.isInteger(v) || v < 1)) throw new Error(`${k} is a whole number from 1, not ${v}`);
    if (kind === 'flag' && typeof v !== 'boolean') throw new Error(`${k} is on or off, not ${v}`);
  }
  mkdirSync(cfg.state, { recursive: true });
  // `delveSources`, a lane until the agents table took delve's sources (2026-12-21), goes at the next write.
  const { delveSources: _, ...kept } = limitsOf(cfg);
  const tmp = `${limitsPathOf(cfg)}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...kept, ...patch }, null, 2)}\n`);
  renameSync(tmp, limitsPathOf(cfg));
};

/** The ledgers a live process of kind `does` holds now (`delve`, `fix`). */
export const liveScoursIn = (cfg, does) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^fix-\d+$/.test(e.name))
    .map((e) => e.name).filter((id) => liveScourOf(cfg, id, 0)?.does === does);
};
