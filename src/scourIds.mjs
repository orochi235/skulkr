/**
 * Scour's area ids (docs/scour.md "Names"). An area's computed id is its partition area's, `_<n>` added for a part of
 * one cut into subareas; the rename table, `<record.dir>/scour/names.json` (computed id → id, committed), gives it
 * another, and that is its id everywhere. The computed id stays an internal key (pinned cuts, tiers). Every id an area
 * has had stays readable: `formerIdsIn` maps each to the id it has now, as `record.dir` reads `formerDirs`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
 *  `formerNames`, chains followed to their end. */
export const formerIdsFrom = (renames, formerNames = {}) => {
  const step = { ...formerNames, ...renames };
  const out = {};
  for (const from of Object.keys(step)) {
    let to = step[from];
    for (let hops = 0; Object.hasOwn(step, to) && step[to] !== to && hops < 64; hops++) to = step[to];
    if (to !== from) out[from] = to;
  }
  return out;
};

/** `formerIdsFrom` over the rename table and former names under `root`. */
export const formerIdsIn = (cfg, root) => formerIdsFrom(renamesIn(cfg, root), formerNamesIn(cfg, root));

/** The id `id` goes by now under `former` (`formerIdsIn`'s): its new id where it had one, else itself. */
export const currentIdFor = (former, id) => (Object.hasOwn(former, id) ? former[id] : id);

/** The computed id behind the current id `id` under `renames` (`renamesIn`'s): the one renamed to it, else itself. */
export const slotFor = (renames, id) => {
  for (const [slot, to] of Object.entries(renames)) if (to === id) return slot;
  return id;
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
