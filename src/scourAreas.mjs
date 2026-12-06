/**
 * Scour's areas: the partition's, each cut into subareas past its target size (docs/scour.md "Subareas"). Rounds read
 * the partition alone. With `saturate.subareas.arms` unset, scour's areas are the partition's.
 */
import { createHash } from 'node:crypto';
import { subareaIdOf } from './areaIds.mjs';
import { gitIn } from './batch.mjs';
import { emptyLedger, freezeCommitOf } from './ledger.mjs';
import { partitionAt } from './partition.mjs';
import { pinnedCutsOf, pinnedRunsOf } from './scourCuts.mjs';
import { linesByFileAt } from './scourLines.mjs';

/** The arm `id` falls in, from a hash of its id: a target line count, or null for an area left whole. */
export const armOf = (id, arms) => arms[createHash('sha1').update(id).digest().readUInt32BE(0) % arms.length];

/**
 * `files` (in path order) cut into the fewest contiguous runs of at most about `target` lines, as even as the files
 * allow: each file goes to the run its middle line falls in. One run when the whole fits within `tolerance` times the
 * target, or with no target.
 */
export const cutOf = (files, linesOfFile, target, tolerance = 1) => {
  const total = files.reduce((sum, f) => sum + (linesOfFile.get(f) ?? 0), 0);
  const n = target && total > target * tolerance ? Math.ceil(total / target) : 1;
  if (n <= 1) return [files];
  const runs = Array.from({ length: n }, () => []);
  let before = 0;
  for (const f of files) {
    const lines = linesOfFile.get(f) ?? 0;
    runs[Math.min(n - 1, Math.floor(((before + lines / 2) * n) / total))].push(f);
    before += lines;
  }
  return runs.filter((r) => r.length);
};

export { subareaIdOf, partitionAreaOf } from './areaIds.mjs';

const cache = new Map();

/**
 * Scour's areas at `ref`, sorted by id: `{ id, files }`, and with arms set, the area's `target` (null for a control),
 * and on a subarea its `parent`. An area whose cut is pinned (`scourCuts.mjs`) keeps it; the rest are cut at `ref`.
 */
export const scourAreasAt = (cfg, root, ref = 'HEAD') => {
  const areas = partitionAt(cfg, root, ref);
  const arms = cfg.saturate?.subareas?.arms;
  if (!arms?.length) return areas;
  const tolerance = cfg.saturate.subareas.tolerance ?? 1;
  const commit = gitIn(root)('rev-parse', '--verify', `${ref}^{commit}`);
  const pins = pinnedCutsOf(cfg);
  const key = `${root}\0${commit}\0${JSON.stringify(arms)}\0${tolerance}\0${JSON.stringify(pins)}`;
  if (cache.has(key)) return cache.get(key);
  const lines = linesByFileAt(root, commit, areas.flatMap((a) => a.files));
  const out = areas.flatMap((a) => {
    const target = armOf(a.id, arms);
    const runs = pins[a.id] ? pinnedRunsOf(a.files, pins[a.id]) : cutOf(a.files, lines, target, tolerance);
    if (runs.length === 1) return [{ ...a, target }];
    return runs.map((files, i) => ({ id: subareaIdOf(a.id, i + 1), files, target, parent: a.id }));
  }).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (cache.size >= 8) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
};

/** The scour area `id` at `commit`; throws when it has no area there. */
export const requireScourAreaAt = (cfg, root, id, commit) => {
  const found = scourAreasAt(cfg, root, commit).find((a) => a.id === id);
  if (!found) throw new Error(`no scour area named ${id} at ${commit.slice(0, 10)}; see ${cfg.partition.path}`);
  return found;
};

/** A new, empty ledger for the scour area `id` at `commit`, carrying its arm's `target` and its `parent` where it has them. */
export const emptyScourLedgerAt = (cfg, root, id, commit) => {
  const area = requireScourAreaAt(cfg, root, id, commit);
  return { ...emptyLedger(id, commit, area.files), ...('target' in area ? { target: area.target } : {}), ...(area.parent ? { parent: area.parent } : {}) };
};

/** Each of scour's areas at `ref` (subareas included) by id, with the lines its files hold there, for the dashboard's
 *  map to size by. Counted once per commit. */
export const areaLinesAt = (cfg, root, ref = 'HEAD') => {
  const commit = gitIn(root)('rev-parse', '--verify', `${ref}^{commit}`);
  const key = `lines\0${root}\0${commit}\0${JSON.stringify(cfg.saturate?.subareas ?? null)}`;
  if (cache.has(key)) return cache.get(key);
  const lines = fileLinesAt(cfg, root, commit);
  const out = Object.fromEntries(scourAreasAt(cfg, root, commit).map((a) => [a.id, a.files.reduce((n, f) => n + (lines.get(f) ?? 0), 0)]));
  if (cache.size >= 8) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
};

/** The lines each of scour's areas' files holds at `ref`, by path. Counted once per commit. */
export const fileLinesAt = (cfg, root, ref = 'HEAD') => {
  const commit = gitIn(root)('rev-parse', '--verify', `${ref}^{commit}`);
  const key = `fileLines\0${root}\0${commit}\0${JSON.stringify(cfg.saturate?.subareas ?? null)}`;
  if (cache.has(key)) return cache.get(key);
  const out = linesByFileAt(root, commit, scourAreasAt(cfg, root, commit).flatMap((a) => a.files));
  if (cache.size >= 8) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
};

/** The subareas among scour's areas at `ref`, each `{ id, parent, files }` with its file count, for the dashboard's map. */
export const subareasAt = (cfg, root, ref = 'HEAD') => scourAreasAt(cfg, root, ref)
  .flatMap((a) => (a.parent ? [{ id: a.id, parent: a.parent, files: a.files.length }] : []));

/** Each of scour's areas at `ref` by id with its arm's target line count, null for a control left whole; empty with
 *  arms unset. A subarea carries its parent's. */
export const areaTargetsAt = (cfg, root, ref = 'HEAD') => Object.fromEntries(scourAreasAt(cfg, root, ref)
  .flatMap((a) => ('target' in a ? [[a.id, a.target]] : [])));

/**
 * `skulkr scour areas [areas…] [--at <sha>] [--json]`: scour's areas at `main` (or `--at`), subareas included, for a
 * reviewer outside skulkr (the Codex skill) to pick an area and read its files. Bare, one line per area: its id, its
 * lines, its file count and the partition area it is part of; naming areas, their files one per line; `--json`, both,
 * with each file's lines as `fileLines`.
 * Reads no ledger, so it does not break a reviewer's blindness.
 * @param {any} cfg @param {string} root @param {string[]} ids @param {{ at?: string, json?: boolean }} args
 * @param {(line: string) => void} say
 */
export const scourAreasCommand = (cfg, root, ids, { at, json }, say) => {
  const commit = freezeCommitOf(cfg, root, at);
  const all = scourAreasAt(cfg, root, commit);
  const lines = areaLinesAt(cfg, root, commit);
  const picked = ids.length === 0 ? all : ids.map((id) => requireScourAreaAt(cfg, root, id, commit));
  const out = picked.map((a) => ({ id: a.id, ...(a.parent ? { parent: a.parent } : {}), lines: lines[a.id] ?? 0, files: a.files }));
  if (json) {
    const byFile = fileLinesAt(cfg, root, commit);
    say(JSON.stringify({ commit, areas: out.map((a) => ({ ...a, fileLines: Object.fromEntries(a.files.map((f) => [f, byFile.get(f) ?? 0])) })) }, null, 1));
  }
  else if (ids.length > 0) for (const a of out) for (const f of a.files) say(f);
  else {
    const width = Math.max(0, ...out.map((a) => a.id.length));
    const linesWidth = Math.max(0, ...out.map((a) => a.lines.toLocaleString('en-US').length));
    const filesWidth = Math.max(0, ...out.map((a) => String(a.files.length).length));
    for (const a of out) {
      say(`${a.id.padEnd(width)}  ${a.lines.toLocaleString('en-US').padStart(linesWidth)} lines  ${String(a.files.length).padStart(filesWidth)} files${a.parent ? `  part of ${a.parent}` : ''}`);
    }
  }
  return out;
};
