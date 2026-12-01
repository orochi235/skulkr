/**
 * The delve cap: how many delves may be live at once. Nothing starts delves by it since the fix drain stopped resuming
 * them (21cb244); `skulkr scour cap` still prints and sets it (docs/TODO.md, "The delve cap has no reader").
 * Read again at every check from `<state>/limits.json`'s `delves`, so `skulkr scour cap` and the dashboard's pref reach
 * a drain already going; else the config's `saturate.delves`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveScourOf } from './delveLive.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

const limitsPathOf = (cfg) => join(cfg.state, 'limits.json');

const limitsOf = (cfg) => {
  try { return JSON.parse(readFileSync(limitsPathOf(cfg), 'utf8')) ?? {}; } catch { return {}; }
};

/** How many delves may be live at once: `limits.json`'s `delves`, else `saturate.delves`. */
export const delveCapOf = (cfg) => {
  const n = limitsOf(cfg).delves;
  return Number.isInteger(n) && n >= 0 ? n : cfg.saturate.delves;
};

/** Sets the delve cap in `limits.json`, keeping its other keys. */
export const setDelveCap = (cfg, n) => {
  if (!Number.isInteger(n) || n < 0) throw new Error(`the delve cap is a whole number of delves, not ${n}`);
  mkdirSync(cfg.state, { recursive: true });
  const tmp = `${limitsPathOf(cfg)}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...limitsOf(cfg), delves: n }, null, 2)}\n`);
  renameSync(tmp, limitsPathOf(cfg));
};

/** The ledgers a live process of kind `does` holds now (`delve`, `fix`). */
export const liveScoursIn = (cfg, does) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^fix-\d+$/.test(e.name))
    .map((e) => e.name).filter((id) => liveScourOf(cfg, id, 0)?.does === does);
};
