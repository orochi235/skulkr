/**
 * The delve queue's cut (docs/scour.md "Delve queue cut"): the areas above it, which the delve drain delves to their
 * stop rule, kept in `<state>/scour/delve-run.json`, and the drain `skulkr scour cut` starts when none is live, its pid
 * in `delve-drain.json`. As many delves run at once as its lanes say (`lanes.mjs`), read again at every check. Below the
 * cut, areas wait and nothing takes them.
 */
import { splitPendingIn } from './scourSplit.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanesOf, liveScoursIn } from './lanes.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { bump, bumpsOf } from './scourBumps.mjs';
import { holdDrain, liveDrainOf, startDrainOf, writeJson } from './scourFixRun.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

const cutFileOf = (cfg) => join(scourStateDirOf(cfg), 'delve-run.json');

/** The areas above the delve queue's cut, first to start first. */
export const delveCutOf = (cfg) => {
  try {
    const ids = JSON.parse(readFileSync(cutFileOf(cfg), 'utf8'));
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
};

/** Sets the areas above the delve queue's cut. */
export const writeDelveCut = (cfg, ids) => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  writeJson(cutFileOf(cfg), [...new Set(ids)]);
};

/** The live delve drain's pid, or null. */
export const liveDelveDrainOf = (cfg) => liveDrainOf(cfg, 'delve');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * `skulkr scour run --cut`, the delve drain: whenever fewer delves than `lanes()` are live, it takes the first area above
 * the cut no delve holds, drops it from the cut and its bump, and starts `skulkr scour delve <area>`; it ends once the
 * cut is empty and its delves are done. With `refill()` false it starts none past its first `lanes()`, so a delve that
 * ends is not replaced, and it ends with its last. A delve that dies before taking its lease puts its area back and
 * stops the drain.
 */
export const drainDelveCut = async (cfg, { root, say, lanes = () => lanesOf(cfg).delves, refill = () => lanesOf(cfg).delveRefill, liveDelves = () => liveScoursIn(cfg, 'delve'), pollMs = 30_000 }) => {
  if (!cfg.file) throw new Error('the delve drain starts its delves with --config, and this config has no file');
  const mine = new Map();
  let started = 0;
  const release = holdDrain(cfg, 'delve');
  try {
    for (;;) {
      const live = liveDelves();
      for (const [area, child] of mine) if (child.exitCode !== null && !live.includes(area)) mine.delete(area);
      const cut = delveCutOf(cfg);
      if (cut.length === 0 && mine.size === 0) return;
      if (!refill() && started >= lanes()) {
        if (mine.size === 0) return;
        await sleep(pollMs);
        continue;
      }
      const area = cut.find((id) => !live.includes(id));
      if (area === undefined || live.length >= lanes()) {
        await sleep(pollMs);
        continue;
      }
      // A parent whose fix run held it at the last split (or newly cut) splits now, so its parts' figures are their own.
      await splitPendingIn(cfg, root).then(({ split }) => split.length && say(`delve cut: split ${split.map((x) => x.parent).join(', ')}`), (e) => say(`delve cut: split failed: ${e.message}`));
      writeDelveCut(cfg, delveCutOf(cfg).filter((id) => id !== area));
      if (bumpsOf(cfg).delve.includes(area)) bump(cfg, 'delve', [area], true);
      const log = join(scourStateDirOf(cfg), `delve-${area}.log`);
      const out = openSync(log, 'w');
      const child = spawn(process.execPath, [BIN, 'scour', 'delve', area, '--config', cfg.file], { cwd: root, detached: true, stdio: ['ignore', out, out] });
      child.unref();
      mine.set(area, child);
      started += 1;
      say(`delve cut: started ${area} (pid ${child.pid}, ${live.length + 1} of ${lanes()} at once); log ${log}`);
      // Its lease takes a moment; wait for it before counting lanes again.
      for (let i = 0; i < 20 && !liveDelves().includes(area) && child.exitCode === null; i++) await sleep(1000);
      if (child.exitCode !== null && child.exitCode !== 0 && !liveDelves().includes(area)) {
        writeDelveCut(cfg, [area, ...delveCutOf(cfg)]);
        say(`delve cut: ${area}'s delve died before it started (exit ${child.exitCode}); put it back and stopped; see ${log}`);
        throw new Error(`the delve of ${area} died before it started; see ${log}`);
      }
    }
  } finally { release(); }
};

/** `skulkr scour cut [areas…] [--clear]`: sets the areas above the delve queue's cut and starts the drain if any are and
 *  none is live; with neither, prints the cut. */
export const scourCutCommand = (cfg, root, ids, args, say) => {
  if (args.clear && ids.length) throw new Error('scour cut takes areas or --clear, not both');
  if (ids.length || args.clear) {
    const known = new Set(scourAreasAt(cfg, root, cfg.git.main).map((a) => a.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`scour cut: no area ${unknown.map((w) => JSON.stringify(w)).join(', ')} at ${cfg.git.main}`);
    writeDelveCut(cfg, ids);
    if (ids.length) {
      const drain = startDrainOf(cfg, root, 'delve', ['run', '--cut']);
      say(drain.started ? `delve drain started (pid ${drain.pid})` : `delve drain live (pid ${drain.pid})`);
    }
  }
  const cut = delveCutOf(cfg);
  say(cut.length ? `above the cut: ${cut.join(' ')}` : 'nothing above the cut');
  const lanes = lanesOf(cfg);
  say(`delves at once: ${lanes.delves}${lanes.delveRefill ? '' : ', none started as one ends'}`);
  return cut;
};
