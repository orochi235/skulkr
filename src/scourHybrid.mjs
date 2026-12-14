/**
 * Hybrid drives (docs/scour.md "Guided groups"): which related small areas a guided group pools, over plain rows
 * `{ area, open, batches }` as the fix queue counts them. Pure: `scourGuidePick.mjs` reads the rows from scour's state.
 */

/** A group's defaults: pooled to `target` open defects, at most `maxAreas` areas, only areas under `big` open, and a
 *  group the picker makes holding at least `floor`. */
export const HYBRID = { target: 16, maxAreas: 10, big: 13, floor: 12 };

/** An area's family path: its dotted segments, a recut's `_N` suffix dropped. */
export const familyOf = (area) => area.split('.').map((s) => s.replace(/_\d+$/, ''));

/** The rows a hybrid group may take, in name order: open defects under `big`, a batch to fix (`open` counts questions
 *  too), and none in `held`. */
export const hybridPoolOf = (rows, held = new Set(), { big = HYBRID.big } = {}) => rows
  .filter((r) => r.open > 0 && r.batches > 0 && r.open < big && !held.has(r.area))
  .sort((a, b) => a.area.localeCompare(b.area));

/** Each family prefix of `pool`'s areas with the rows under it, deepest first, then by name. */
const familiesOf = (pool) => {
  const prefixes = new Map();
  for (const r of pool) {
    const p = familyOf(r.area);
    for (let d = 1; d <= p.length; d++) {
      const key = p.slice(0, d).join('.');
      prefixes.set(key, [...(prefixes.get(key) ?? []), r]);
    }
  }
  return [...prefixes].sort(([a], [b]) => b.split('.').length - a.split('.').length || a.localeCompare(b));
};

/** `first` (when given) then `members` in order, packed to `target`: a row that would carry the sum past `target + 4`
 *  is skipped, and packing stops at `maxAreas` areas or once the sum reaches `target`. */
const packedOf = (members, { target, maxAreas }, first = null) => {
  const group = first ? [first] : [];
  let sum = first?.open ?? 0;
  for (const m of members) {
    if (m === first) continue;
    if (group.length === maxAreas || sum >= target) break;
    if (group.length && sum + m.open > target + 4) continue;
    group.push(m);
    sum += m.open;
  }
  return group;
};

/** The sum of `rows`' open defects. */
export const openOf = (rows) => rows.reduce((s, r) => s + r.open, 0);

/** The next group in `pool` (`hybridPoolOf`'s): under the deepest family prefix whose areas sum to `floor` or more,
 *  siblings in name order packed to `target`; null when no family of two or more reaches `floor`. */
export const nextHybridGroupOf = (pool, opts = {}) => {
  const o = { ...HYBRID, ...opts };
  for (const [, members] of familiesOf(pool)) {
    if (members.length < 2 || openOf(members) < o.floor) continue;
    const group = packedOf(members, o);
    if (group.length > 1 && openOf(group) >= o.floor) return group;
  }
  return null;
};

/** The group a drive on `area` widens to: `area` first, then its siblings in `pool` packed to `target` under the
 *  deepest family prefix whose group reaches `floor`, else under its whole family; just `[area's row]` when no sibling
 *  is in `pool`, and null when `area` itself is not (big, held, or with no batch). */
export const hybridGroupFor = (pool, area, opts = {}) => {
  const o = { ...HYBRID, ...opts };
  const anchor = pool.find((r) => r.area === area);
  if (!anchor) return null;
  const path = familyOf(area).join('.');
  const families = familiesOf(pool).filter(([key, members]) => members.length > 1 && (path === key || path.startsWith(`${key}.`)));
  const groups = families.map(([, members]) => packedOf(members, o, anchor));
  return groups.find((g) => g.length > 1 && openOf(g) >= o.floor) ?? groups.at(-1) ?? [anchor];
};
