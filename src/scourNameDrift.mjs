/**
 * Names that drifted off their files (docs/scour.md "Names"): a name sits on a computed id, and a partition that cuts a
 * growing directory by path order shifts which files that id holds, so a name can come to label code it was never
 * given for (Mike, 2026-12-07: svg.smil's SMIL files went to svg.part4_1 and svg.part4_2).
 */
import { gitIn } from './batch.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { namesFileOf, renamesIn } from './scourIds.mjs';

/** Under this share of the files it was named for, a name has drifted. */
const KEPT = 0.5;

/** Each version of the rename table under `root`, oldest first: `{ commit, table }`. */
const tableVersionsAt = (cfg, root) => {
  const git = gitIn(root);
  const file = namesFileOf(cfg);
  const shas = git('log', '--format=%H', '--reverse', '--', file).split('\n').filter(Boolean);
  return shas.map((commit) => {
    try {
      return { commit, table: JSON.parse(git('show', `${commit}:${file}`)) };
    } catch {
      return { commit, table: {} };
    }
  });
};

/** The commit from which `slot` has held `name` without a break through the newest version; null if the newest lacks it. */
const namedSinceIn = (versions, slot, name) => {
  let since = null;
  for (let i = versions.length - 1; i >= 0 && versions[i].table[slot] === name; i--) since = versions[i].commit;
  return since;
};

/**
 * Each name in the table under `root` whose area at `main` keeps under half the files it held when the name was set,
 * with where those files went: `{ slot, name, named, kept, to: [{ id, files }] }`, `to` largest first and `id` each
 * receiver's id now. A frozen default name (`_<n>`) labels nothing, so it is never listed.
 */
export const nameDriftAt = (cfg, root) => {
  const renames = renamesIn(cfg, root);
  const pairs = Object.entries(renames).filter(([slot, name]) => name !== slot && !/_\d+$/.test(name));
  if (pairs.length === 0) return [];
  const versions = tableVersionsAt(cfg, root);
  const bySlotAt = new Map();
  const slotsAt = (ref) => {
    if (!bySlotAt.has(ref)) {
      let areas = [];
      try {
        areas = scourAreasAt(cfg, root, ref, {});
      } catch {}
      bySlotAt.set(ref, new Map(areas.map((a) => [a.id, a.files])));
    }
    return bySlotAt.get(ref);
  };
  const now = slotsAt(cfg.git.main);
  const holder = new Map([...now].flatMap(([slot, files]) => files.map((f) => [f, slot])));
  const out = [];
  for (const [slot, name] of pairs) {
    const since = namedSinceIn(versions, slot, name);
    const named = since && slotsAt(since).get(slot);
    if (!named?.length) continue;
    const here = new Set(now.get(slot) ?? []);
    const kept = named.filter((f) => here.has(f)).length;
    if (kept >= named.length * KEPT) continue;
    const counts = new Map();
    for (const f of named) {
      const to = holder.get(f);
      if (to && to !== slot) counts.set(to, (counts.get(to) ?? 0) + 1);
    }
    const to = [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).map(([s, files]) => ({ id: renames[s] ?? s, files }));
    out.push({ slot, name, named: named.length, kept, to });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
};

/** `drift` lines for `skulkr scour rename`, one per drifted name, and what to do about them. */
export const driftLinesFor = (drift) => [
  ...drift.map(({ name, named, kept, to }) => `drift   ${name}: ${kept} of the ${named} files it was named for still here${to.length ? `; ${to.slice(0, 4).map((t) => `${t.files} in ${t.id}`).join(', ')}` : ''}`),
  ...(drift.length ? ['drift   name each anew (`skulkr scour name`): a name moved onto other files would misread the rulings and trailers that name it'] : []),
];
