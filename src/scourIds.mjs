/**
 * Scour's area ids (docs/scour.md "Names"). An area's computed id is its partition area's, `_<n>` added for a part of
 * one cut into subareas; the rename table, `<record.dir>/scour/names.json` (computed id → id, committed), gives it
 * another, and that is its id everywhere. The computed id stays an internal key (pinned cuts, tiers). Every id an area
 * has had stays readable: `formerIdsIn` maps each to the id it has now, as `record.dir` reads `formerDirs`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { scourAreasAt } from './scourAreas.mjs';

/** The rename table, relative to the project's root. */
export const namesFileOf = (cfg) => `${cfg.record.dir}/scour/names.json`;

/** Ids an area had as a name before it was renamed again or its name cleared, old → the id it went to; committed. */
export const formerIdsFileOf = (cfg) => `${cfg.record.dir}/scour/former-ids.json`;

const objectAt = (path) => {
  if (!path || !existsSync(path)) return {};
  const value = JSON.parse(readFileSync(path, 'utf8'));
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
};

/** The subarea id of part `n` (from 1) of the area computed as `id`. */
export const subareaIdOf = (id, n) => `${id}_${n}`;

/** The rename table under `root`: computed id → id; `{}` with none. */
export const renamesIn = (cfg, root) => objectAt(root && join(root, namesFileOf(cfg)));

/** The renamed ids recorded under `root` beyond the table's own, old → new; `{}` with none. */
export const formerNamesIn = (cfg, root) => objectAt(root && join(root, formerIdsFileOf(cfg)));

/** Every id an area had and no longer has, mapped to its id now: each computed id `renames` renames, and each of
 *  `formerNames`, chains followed to their end. An id in `live` (an area's id now) is no former id, whatever the table
 *  says: a partition can come to make an id an area gave up, and that area keeps it. */
export const formerIdsFrom = (renames, formerNames = {}, live = new Set()) => {
  const step = Object.fromEntries(Object.entries({ ...formerNames, ...renames }).filter(([from]) => !live.has(from)));
  const out = {};
  for (const from of Object.keys(step)) {
    let to = step[from];
    for (let hops = 0; Object.hasOwn(step, to) && step[to] !== to && hops < 64; hops++) to = step[to];
    if (to !== from) out[from] = to;
  }
  return out;
};

/** The ids scour's areas have at `main` under `renames` (the table under `root` by default); none where `main` does not
 *  resolve there. */
export const liveIdsAt = (cfg, root, renames = renamesIn(cfg, root)) => {
  try {
    return new Set(scourAreasAt(cfg, root, cfg.git.main, renames).map((a) => a.id));
  } catch {
    return new Set();
  }
};

/** `formerIdsFrom` over `renames` and `formerNames`, less the ids areas have at `main` under `renames`. */
export const formerIdsAt = (cfg, root, renames, formerNames) => {
  const raw = formerIdsFrom(renames, formerNames);
  return Object.keys(raw).length ? formerIdsFrom(renames, formerNames, liveIdsAt(cfg, root, renames)) : raw;
};

const formerCache = new Map();

/** `formerIdsAt` over the rename table and former names under `root`; read once per `main` commit and table. */
export const formerIdsIn = (cfg, root) => {
  const renames = renamesIn(cfg, root);
  const formerNames = formerNamesIn(cfg, root);
  if (!Object.keys(formerIdsFrom(renames, formerNames)).length) return {};
  let commit = '';
  try { commit = gitIn(root)('rev-parse', '--verify', `${cfg.git.main}^{commit}`).trim(); } catch { /* no main: unfiltered below */ }
  const key = `${root}\0${commit}\0${JSON.stringify(renames)}\0${JSON.stringify(formerNames)}`;
  if (formerCache.has(key)) return formerCache.get(key);
  const out = formerIdsAt(cfg, root, renames, formerNames);
  if (formerCache.size >= 8) formerCache.delete(formerCache.keys().next().value);
  formerCache.set(key, out);
  return out;
};

/** The id `id` goes by now under `former` (`formerIdsIn`'s): its new id where it had one, else itself. */
export const currentIdFor = (former, id) => (Object.hasOwn(former, id) ? former[id] : id);

/** Each table's current ids to the computed ids renamed to them, the first slot winning: tiers and the fix queue ask
 *  per area, per rule, and inside sorts, where a scan of the whole table each time cost `saturate ls` 8 s (2026-12-06). */
const slotsOf = new WeakMap();

/** The computed id behind the current id `id` under `renames` (`renamesIn`'s): the one renamed to it, else itself. */
export const slotFor = (renames, id) => {
  let slots = slotsOf.get(renames);
  if (!slots) {
    slots = new Map();
    for (const [slot, to] of Object.entries(renames)) if (!slots.has(to)) slots.set(to, slot);
    slotsOf.set(renames, slots);
  }
  return slots.get(id) ?? id;
};

/** The partition area the scour area `id` was cut from, looked up through `renames`: a computed id names its part
 *  with `_<n>`, and no partition id holds `_`. */
export const partitionAreaFor = (renames, id) => slotFor(renames, id).replace(/_\d+$/, '');

/** The ids area `id` had before, under `former` (`formerIdsIn`'s). */
export const aliasesFor = (former, id) => Object.keys(former).filter((old) => former[old] === id).sort();

/** For each of `ids` (scour area ids) whose computed id or partition area is not itself, both, by id, looked up through
 *  `renames`: what a reader without the table (the dashboard) needs to cover an area as tiers do. */
export const computedIdsFor = (renames, ids) => Object.fromEntries(ids.flatMap((id) => {
  const slot = slotFor(renames, id);
  const partition = partitionAreaFor(renames, id);
  return slot === id && partition === id ? [] : [[id, { slot, partition }]];
}));
