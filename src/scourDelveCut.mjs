/**
 * The delve queue's cut (docs/scour.md "Delve queue cut"): the areas above it, which the delve drain delves to their
 * stop rule, kept in `<state>/scour/delve-run.json`, and the drain `skulkr scour cut` starts when none is live, its pid
 * in `delve-drain.json`. As many delves run at once as its lanes say (`lanes.mjs`), read again at every check. Below the
 * cut, areas wait and nothing takes them.
 */
import { join } from 'node:path';
import { lanesOf, liveScoursIn } from './lanes.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { bump, bumpsOf } from './scourBumps.mjs';
import { cutOf, drainCut, liveDrainOf, spawnScour, startDrainOf, writeCut } from './scourCut.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { splitPendingIn } from './scourSplit.mjs';

/** The live delve drain's pid, or null. */
export const liveDelveDrainOf = (cfg) => liveDrainOf(cfg, 'delve');

/**
 * `skulkr scour run --cut`, the delve drain: whenever fewer delves than `lanes()` are live, it takes the first area above
 * the cut no delve holds, drops it from the cut and its bump, and starts `skulkr scour delve <area>`; it ends once the
 * cut is empty and its delves are done. With `refill()` false it starts none past its first `lanes()`, so a delve that
 * ends is not replaced, and it ends with its last. A delve that dies before taking its lease puts its area back and
 * stops the drain.
 */
export const drainDelveCut = async (cfg, { root, say, lanes = () => lanesOf(cfg).delves, refill = () => lanesOf(cfg).delveRefill, liveDelves = () => liveScoursIn(cfg, 'delve'), pollMs = 30_000 }) => {
  if (!cfg.file) throw new Error('the delve drain starts its delves with --config, and this config has no file');
  const logOf = (area) => join(scourStateDirOf(cfg), `delve-${area}.log`);
  return drainCut(cfg, 'delve', {
    label: 'delve cut', logOf, lanes, refill, say, pollMs,
    live: liveDelves,
    above: () => cutOf(cfg, 'delve'),
    putBack: (area) => writeCut(cfg, 'delve', [area, ...cutOf(cfg, 'delve')]),
    start: async (area) => {
      const live = liveDelves().length;
      // A parent whose fix run held it at the last split (or newly cut) splits now, so its parts' figures are their own.
      await splitPendingIn(cfg, root).then(({ split }) => split.length && say(`delve cut: split ${split.map((x) => x.parent).join(', ')}`), (e) => say(`delve cut: split failed: ${e.message}`));
      writeCut(cfg, 'delve', cutOf(cfg, 'delve').filter((id) => id !== area));
      if (bumpsOf(cfg).delve.includes(area)) bump(cfg, 'delve', [area], true);
      const child = spawnScour(cfg, root, ['delve', area], logOf(area));
      say(`delve cut: started ${area} (pid ${child.pid}, ${live + 1} of ${lanes()} at once); log ${logOf(area)}`);
      return child;
    },
  });
};

/** `skulkr scour cut [areas…] [--clear]`: sets the areas above the delve queue's cut and starts the drain if any are and
 *  none is live; with neither, prints the cut. */
export const scourCutCommand = (cfg, root, ids, args, say) => {
  if (args.clear && ids.length) throw new Error('scour cut takes areas or --clear, not both');
  if (ids.length || args.clear) {
    const known = new Set(scourAreasAt(cfg, root, cfg.git.main).map((a) => a.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`scour cut: no area ${unknown.map((w) => JSON.stringify(w)).join(', ')} at ${cfg.git.main}`);
    writeCut(cfg, 'delve', ids);
    if (ids.length) {
      const drain = startDrainOf(cfg, root, 'delve', ['run', '--cut']);
      say(drain.started ? `delve drain started (pid ${drain.pid})` : `delve drain live (pid ${drain.pid})`);
    }
  }
  const cut = cutOf(cfg, 'delve');
  say(cut.length ? `above the cut: ${cut.join(' ')}` : 'nothing above the cut');
  const lanes = lanesOf(cfg);
  say(`delves at once: ${lanes.delves}${lanes.delveRefill ? '' : ', none started as one ends'}`);
  return cut;
};
