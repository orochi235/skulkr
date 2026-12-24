/**
 * `skulkr scour fix`'s triage: which of a ledger's defects go to a fixer, and in which batches. No model reads the code
 * here (docs/scour.md "Decided"); batches only group what a fixer can do in one sitting.
 */
import { isRecurrent } from './triageFields.mjs';

/** The most defects one fixer is handed unless `--size` says otherwise. */
export const BATCH_MAX = 16;

/** The largest `--size` and `--defects` batch: a full-size round takes an area's whole open list in one fixer (Mike, 2026-12-06). */
export const SIZE_LIMIT = 32;

/** A `where` or `fix` entry's file: `src/a.ts:120 (fn)` and `` `src/a.ts` (`fn`) `` are `src/a.ts`. */
export const fileOf = (where) => String(where ?? '').replace(/`/g, '').trim().split(/[\s:(]/)[0] ?? '';

/** The line a `where` names, for ordering within a file; 0 when it names none. */
const lineOf = (where) => Number(/:(\d+)/.exec(String(where ?? ''))?.[1] ?? 0);

const PATHLIKE = /\/.*\.[a-z0-9]+$/i;

/**
 * An entry a reviewer wrote as a file, made the repository path it names: itself when the ledger lists it, the one
 * ledger file it is the tail of (`CurveEditor/x.ts`), itself when it at least looks like a path, else nothing (prose
 * such as `[track.min`).
 */
export const resolvedFile = (entry, known = []) => {
  const f = fileOf(entry);
  if (!f) return null;
  const tails = known.filter((k) => k !== f && k.endsWith(`/${f}`));
  if (known.includes(f) && tails.length === 0) return f;
  if (tails.length === 1) return tails[0];
  return PATHLIKE.test(f) ? f : null;
};

/** The files a fix for `d` would touch: its `fix` list, else the file its `where` names, each resolved (`resolvedFile`). */
export const filesOf = (d, known = []) => {
  const listed = (d.fix ?? []).map((f) => resolvedFile(f, known)).filter(Boolean);
  return listed.length ? [...new Set(listed)] : [resolvedFile(d.where, known)].filter(Boolean);
};

/** The fixed defects `d` recurs from, oldest first, each its ledger's: the one its `recurs` names, the one that names, and on back. */
export const recurredIn = (ledger, d) => {
  const byId = new Map(ledger.defects.map((x) => [x.id, x]));
  const back = [];
  const seen = new Set([d.id]);
  for (let at = byId.get(d.recurs); at && !seen.has(at.id); at = byId.get(at.recurs)) {
    seen.add(at.id);
    back.unshift({ id: at.id, claim: at.claim, where: at.where });
  }
  return back;
};

/**
 * The fix plan for a ledger's open defects: `design`-sized ones set aside to ask unless `cleared` (`clearedIn`'s, ids a
 * `fix` ruling sends back, each to its ruling's `why`, carried as `direction` at any size), the rest in batches of defects
 * that share a file a fix would touch or a stated cause, so one fixer reads each file once. A group larger than
 * `size` (`BATCH_MAX` unless given) is split in file and line order, keeping neighbors together. The symptoms of one
 * cause (`causes`, `causesIn`'s) are one fix: they stand together, each with it as `oneFix`, and are never split, even
 * past `size`, so no two fixers are told to make the same change. Each defect carries `recurrent`,
 * and one that `recurs` the fixed defects before it as `recurred` (`recurredIn`'s).
 */
export const fixPlanFor = (ledger, { open = /** @type {(d: any) => boolean} */ (() => true), recurrent, size = BATCH_MAX, cleared = new Map(), causes = /** @type {Map<string, { id: string, ids: string[], why: string }>} */ (new Map()) } = {}) => {
  const occasions = ledger.occasions.length;
  // The ledger's files, and the full paths reviewers named outside them, which a shorter mention may be the tail of.
  const named = ledger.defects.flatMap((d) => (d.fix ?? []).map(fileOf)).filter((f) => (f.match(/\//g) ?? []).length >= 2);
  const known = [...new Set([...(ledger.files ?? []), ...named])];
  const defects = ledger.defects.filter(open).map((d) => ({ ...d, files: filesOf(d, known), recurrent: isRecurrent(d.sightings.length, occasions, recurrent),
    ...(cleared.get(d.id) ? { direction: cleared.get(d.id) } : {}), ...(causes.has(d.id) ? { oneFix: causes.get(d.id) } : {}), ...(d.recurs ? { recurred: recurredIn(ledger, d) } : {}) }));
  const ask = defects.filter((d) => d.size === 'design' && !cleared.has(d.id));
  const toFix = defects.filter((d) => d.size !== 'design' || cleared.has(d.id));
  // Union-find over the defects, joined by shared files, shared causes, and one ruling's cause.
  const parent = toFix.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a, b) => { parent[find(a)] = find(b); };
  const firstBy = new Map();
  toFix.forEach((d, i) => {
    const keys = [...d.files.map((f) => `file:${f}`), ...(d.cause ? [`cause:${d.cause.trim().toLowerCase()}`] : []), ...(d.oneFix ? [`fix:${d.oneFix.id}`] : [])];
    for (const k of keys) {
      if (firstBy.has(k)) join(i, firstBy.get(k));
      else firstBy.set(k, i);
    }
  });
  const groups = new Map();
  toFix.forEach((d, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), d]));
  const inOrder = (a, b) => fileOf(a.where).localeCompare(fileOf(b.where)) || lineOf(a.where) - lineOf(b.where);
  const batches = [...groups.values()]
    .flatMap((g) => {
      const each = Math.ceil(g.length / Math.ceil(g.length / size));
      // Each cause's symptoms as one unit, where the first of them stands.
      const units = [...Map.groupBy([...g].sort(inOrder), (d) => d.oneFix?.id ?? d.id).values()];
      return units.reduce((parts, unit) => {
        const last = parts.at(-1);
        if (last && last.length + unit.length <= each) last.push(...unit);
        else parts.push([...unit]);
        return parts;
      }, /** @type {(typeof g)[]} */ ([]));
    })
    // Groups that share nothing fill a batch to the cap, largest first, each kept whole: one fixer for many defects
    // costs less per defect and fixes no smaller a share (docs/scour.md "Batching saves").
    .sort((a, b) => b.length - a.length || inOrder(a[0], b[0]));
  const packed = [];
  for (const b of batches) {
    const room = packed.find((p) => p.length + b.length <= size);
    if (room) room.push(...b);
    else packed.push([...b]);
  }
  return {
    batches: packed.map((ds, k) => ({ n: k + 1, defects: ds, files: [...new Set(ds.flatMap((d) => d.files))].sort() })),
    ask,
  };
};

/** The plan as terminal lines: each batch's files and defects, recurrent ones marked, then what goes to ask. */
export const fixPlanLines = (area, plan) => [
  `${area}: ${plan.batches.reduce((n, b) => n + b.defects.length, 0)} defects in ${plan.batches.length} batches${plan.ask.length ? `, ${plan.ask.length} to ask` : ''}`,
  ...plan.batches.flatMap((b) => [
    `batch ${b.n} · ${b.defects.length} · ${b.files.join(', ')}`,
    ...b.defects.map((d) => `  ${d.id.padEnd(4)} ${d.recurrent ? '↻' : ' '} ${(d.size ?? '?').padEnd(8)} ${d.oneFix ? `${d.oneFix.id}: ` : ''}${d.claim.slice(0, 96)}`),
  ]),
  ...(plan.ask.length ? ['ask (design-sized)', ...plan.ask.map((d) => `  ${d.id.padEnd(4)}   ${d.claim.slice(0, 96)}`)] : []),
];
