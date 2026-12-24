/**
 * The delve queue's cut (docs/scour.md "Delve queue cut"): the areas above it, which the delve drain delves to their
 * stop rule, kept in `<state>/scour/delve-run.json`, and the drain `skulkr scour delve run` starts when none is live, its pid
 * in `delve-drain.json`. As many delves run at once as its lanes say (`lanes.mjs`), read again at every check. Below the
 * cut, areas wait and nothing takes them. An area cut with `--sources` keeps them in `delve-sources.json` until its
 * delve starts; the rest review with the agents table's delve sources.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lanesOf, liveScoursIn, setLanes } from './lanes.mjs';
import { ledgerOf } from './ledger.mjs';
import { byLevel, tierFor } from './tiers.mjs';
import { holdsFilesAt, scourAreasAt } from './scourAreas.mjs';
import { scourRuleOf } from './scourPrice.mjs';
import { bump, bumpsOf } from './scourBumps.mjs';
import { aboveCutOf } from './scourAbove.mjs';
import { cutOf, drainCut, liveDrainOf, spawnScour, startDrainOf, writeCut, writeJson } from './scourCut.mjs';
import { requireSources, sourceConfigOf } from './saturateJobs.mjs';
import { agentFor } from './agent/index.mjs';
import { quotaHoldOf } from './quotaGate.mjs';
import { quotaNodeOf } from './quotaStore.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { splitPendingIn } from './scourSplit.mjs';
import { carryPendingIn } from './scourCarry.mjs';
import { isPaused } from './scourPause.mjs';
import { holderOf } from './delveLive.mjs';
import { delveSourceNamesOf } from './agentTable.mjs';

const sourcesFileOf = (cfg) => join(scourStateDirOf(cfg), 'delve-sources.json');

/** `{ <area>: [sources…] }`, the areas above the cut given their own sources. */
export const cutSourcesOf = (cfg) => {
  try {
    const m = JSON.parse(readFileSync(sourcesFileOf(cfg), 'utf8'));
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch { return {}; }
};

const writeCutSources = (cfg, map) => writeJson(sourcesFileOf(cfg), map);

/** The sources `area`'s delve reviews with: its own from the cut, else the agents table's, read now. */
export const delveSourcesFor = (cfg, area) => sourcesIn(cutSourcesOf(cfg), delveSourceNamesOf(cfg), area);

const sourcesIn = (cut, lane, area) => (Array.isArray(cut[area]) && cut[area].length ? cut[area] : lane);

/** Each area's stop rule as its next delve would price it (README "Pricing by source"): `scourRuleOf` for
 *  `delveSourcesFor`'s sources, priced once per set of sources over `ledgers`. */
export const delveRulesFor = (cfg, root, ledgers = undefined) => {
  const rules = new Map();
  const cut = cutSourcesOf(cfg);
  const lane = delveSourceNamesOf(cfg);
  return (area) => {
    const sources = sourcesIn(cut, lane, area);
    const key = sources.join(',');
    if (!rules.has(key)) rules.set(key, scourRuleOf(cfg, root, { sources }, ledgers));
    return rules.get(key);
  };
};

/** The live delve drain's pid, or null. */
export const liveDelveDrainOf = (cfg) => liveDrainOf(cfg, 'delve');

/**
 * `skulkr scour delve drain`, the delve drain: whenever fewer delves than `lanes()` are live, it takes the first area above
 * the cut no scour holds (a guided fix waiting to land holds its areas), leaving a held one in the cut, drops it from the cut and its bump, and starts `skulkr scour delve <area> --sources … --at-least 1`
 * (`delveSourcesFor`), so an area queued by hand delves once whatever its stop gates say; it ends once the
 * cut is empty and its delves are done. With `refill()` false it starts none past its first `lanes()`, so a delve that
 * ends is not replaced, and it ends with its last. A delve that dies before taking its lease puts its area back to be
 * tried again after a poll; a second such death in a row stops the drain.
 */
export const drainDelveCut = async (cfg, { root, say, lanes = () => lanesOf(cfg).delves, refill = () => lanesOf(cfg).delveRefill, liveDelves = () => liveScoursIn(cfg, 'delve'), holds = (area) => holdsFilesAt(cfg, root, area), pollMs = 30_000 }) => {
  if (!cfg.file) throw new Error('the delve drain starts its delves with --config, and this config has no file');
  const logOf = (area) => join(scourStateDirOf(cfg), `delve-${area}.log`);
  return drainCut(cfg, 'delve', {
    label: 'delve cut', logOf, lanes, refill, say, pollMs,
    live: liveDelves,
    pick: (ids, busy) => ids.find((id) => !busy.includes(id) && holderOf(cfg, id) === null),
    paused: () => isPaused(cfg, 'delve'),
    // An area is held by its own sources' account: one reviewed on Codex alone starts all the same.
    heldBy: () => {
      const bySource = new Map();
      const whyOf = (source) => {
        if (!bySource.has(source)) bySource.set(source, quotaHoldOf(cfg, agentFor(sourceConfigOf(cfg, source), 'delve'), { node: quotaNodeOf(cfg) }));
        return bySource.get(source);
      };
      return (area) => delveSourcesFor(cfg, area).map(whyOf).find(Boolean) ?? null;
    },
    above: () => aboveCutOf(cfg, 'delve'),
    putBack: (area) => writeCut(cfg, 'delve', [area, ...cutOf(cfg, 'delve')]),
    // Once per burst of starts, not per start (each scan took 25–65 s): a parent whose fix run held it at the last split
    // (or newly cut) splits now, so its parts' figures are their own,
    prepare: async () => {
      await splitPendingIn(cfg, root, [], 'the delve cut, before starting delves').then(({ split }) => split.length && say(`delve cut: split ${split.map((x) => x.parent).join(', ')}`), (e) => say(`delve cut: split failed: ${e.message}`));
      // and a ledger whose files another area holds now carries its open defects there.
      await carryPendingIn(cfg, root, { by: 'the delve cut, before starting delves' }).then(({ carried }) => carried.length && say(`delve cut: carried ${carried.map((x) => `${x.from} → ${x.to.join(', ')}`).join('; ')}`), (e) => say(`delve cut: carry failed: ${e.message}`));
    },
    start: async (area) => {
      const live = liveDelves().length;
      writeCut(cfg, 'delve', cutOf(cfg, 'delve').filter((id) => id !== area));
      if (bumpsOf(cfg).delve.includes(area)) bump(cfg, 'delve', [area], true);
      if (!holds(area)) { say(`delve cut: ${area} holds no files; dropped`); return null; }
      const sources = delveSourcesFor(cfg, area);
      const own = cutSourcesOf(cfg);
      if (area in own) {
        delete own[area];
        writeCutSources(cfg, own);
      }
      // Queued by hand, it delves at least once, whatever its gates say (Mike, 2026-12-14).
      const child = spawnScour(cfg, root, ['delve', area, '--sources', sources.join(','), '--at-least', '1'], logOf(area));
      say(`delve cut: started ${area} on ${sources.join(', ')} (pid ${child.pid}, ${live + 1} of ${lanes()} at once); log ${logOf(area)}`);
      return child;
    },
  });
};

/** `skulkr scour delve run [areas…] [--sources a,b]` and `delve ls` (`queueArgvOf` reads them as `cut`, `cut --clear`): sets the areas above the delve queue's cut, those named
 *  reviewing with `--sources` when it is given, and starts the drain if any are and none is live; with neither, prints
 *  the cut. An area keeps sources it was cut with through a later cut that names none, while it stays above the cut. */
export const scourCutCommand = (cfg, root, ids, args, say) => {
  if (args.clear && ids.length) throw new Error('scour delve run takes areas, or none to clear its cut');
  if (args.sourcesGiven && !ids.length) throw new Error('scour delve run --sources names the areas it applies to');
  if (args.sourcesGiven) requireSources(cfg, args.sources);
  if (ids.length || args.clear) {
    const known = new Set(scourAreasAt(cfg, root, cfg.git.main).map((a) => a.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`scour delve run: no area ${unknown.map((w) => JSON.stringify(w)).join(', ')} at ${cfg.git.main}`);
    writeCut(cfg, 'delve', ids);
    const kept = Object.fromEntries(Object.entries(cutSourcesOf(cfg)).filter(([id]) => ids.includes(id)));
    if (args.sourcesGiven) for (const id of ids) kept[id] = args.sources;
    writeCutSources(cfg, kept);
    if (ids.length) {
      const drain = startDrainOf(cfg, root, 'delve', ['delve', 'drain']);
      say(drain.started ? `delve drain started (pid ${drain.pid})` : `delve drain live (pid ${drain.pid})`);
    }
  }
  const cut = cutOf(cfg, 'delve');
  const own = cutSourcesOf(cfg);
  say(cut.length ? `above the cut: ${cut.map((id) => (own[id] ? `${id} (${own[id].join(', ')})` : id)).join(' ')}` : 'nothing above the cut');
  const lanes = lanesOf(cfg);
  say(`delves at once: ${lanes.delves}${lanes.delveRefill ? '' : ', none started as one ends'}; reviewing with ${delveSourceNamesOf(cfg).join(', ')} unless named`);
  return cut;
};

/** Scour's areas at `main`'s tip no ledger holds yet, by priority, then id: none ignored (`tier … off`), none that holds no
 *  file, and no part of a split whose parent has a ledger, since splitting it gives the part one from the parent's. */
export const unledgeredAreasOf = (cfg, root) => {
  const tier = tierFor(cfg);
  return scourAreasAt(cfg, root, cfg.git.main)
    .filter((a) => a.files.length && tier(a.id) !== 'off' && !ledgerOf(cfg, a.id) && !(a.parent && ledgerOf(cfg, a.parent)))
    .map((a) => ({ id: a.id, tier: tier(a.id) }))
    .sort((a, b) => byLevel(a.tier, b.tier) || (a.id < b.id ? -1 : 1))
    .map((a) => a.id);
};

/** `skulkr scour delve new [--lanes N] [--sources a,b] [--dry]`: every area with no ledger yet (`unledgeredAreasOf`) goes
 *  above the delve queue's cut, after those already there, and the drain starts if none is live, delving `--lanes` of
 *  them at once (set in the lanes, so a live drain takes it too). `--sources` sets the sources those it adds review
 *  with; `--dry` lists them and changes nothing. Answers the areas it added. */
export const delveNewCommand = (cfg, root, args, say) => {
  const lanes = args.lanes === undefined ? undefined : Number(args.lanes);
  if (lanes !== undefined && (!Number.isInteger(lanes) || lanes < 1)) throw new Error(`--lanes wants a whole number of delves, not ${args.lanes}`);
  if (args.sourcesGiven) requireSources(cfg, args.sources);
  const cut = cutOf(cfg, 'delve');
  const fresh = unledgeredAreasOf(cfg, root).filter((id) => !cut.includes(id));
  say(fresh.length ? `no ledger yet: ${fresh.join(' ')}` : 'every area has a ledger or is above the cut already');
  if (args.dry) return fresh;
  if (lanes !== undefined) setLanes(cfg, { delves: lanes });
  if (fresh.length) {
    writeCut(cfg, 'delve', [...cut, ...fresh]);
    if (args.sourcesGiven) writeCutSources(cfg, { ...cutSourcesOf(cfg), ...Object.fromEntries(fresh.map((id) => [id, args.sources])) });
  }
  if (fresh.length || cut.length) {
    const drain = startDrainOf(cfg, root, 'delve', ['delve', 'drain']);
    say(drain.started ? `delve drain started (pid ${drain.pid})` : `delve drain live (pid ${drain.pid})`);
  }
  say(`delves at once: ${lanesOf(cfg).delves}; ${fresh.length + cut.length} above the cut`);
  return fresh;
};
