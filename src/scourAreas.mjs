/**
 * Scour's areas: the partition's, each cut into subareas past its target size (docs/scour.md "Subareas"), each going by
 * the id the rename table gives it (docs/scour.md "Names"). Rounds read the partition alone. With
 * `saturate.subareas.arms` unset, scour's areas are the partition's, renamed.
 */
import { createHash } from 'node:crypto';
import { gitIn } from './batch.mjs';
import { emptyLedger, freezeCommitOf } from './ledger.mjs';
import { partitionAt } from './partition.mjs';
import { pinnedCutsOf, pinnedRunsOf } from './scourCuts.mjs';
import { currentIdFor, renamesIn, subareaIdOf } from './scourIds.mjs';
import { codeLinesOf } from './codeLines.mjs';
import { linesByFileAt, rawLinesOf } from './scourLines.mjs';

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

const cache = new Map();

/** `area` under `renames`: its id the table's, its computed one kept as `slot` where they differ, and its parent's
 *  renamed alike. */
const renamedIn = (renames, area) => {
  const id = currentIdFor(renames, area.id);
  const parent = area.parent && currentIdFor(renames, area.parent);
  return { ...area, id, ...(id !== area.id ? { slot: area.id } : {}), ...(parent ? { parent } : {}) };
};

/** The renames among `renames` whose new id is no area's computed id among `computed` (`{ id, parent }`), which keeps it:
 *  `renameClashesIn` lists the rest. */
const usableRenamesIn = (renames, computed) => {
  const clashes = new Set(renameClashesIn(renames, computed).map(([slot]) => slot));
  return Object.fromEntries(Object.entries(renames).filter(([slot]) => !clashes.has(slot)));
};

/** Each `[slot, name]` of `renames` whose name is, ignoring case, the computed id of another area among `computed`
 *  (`{ id, parent }`) that is not renamed itself: a partition that came to make the name after it was set. Case counts
 *  since a ledger's directory is named by its id, and on a case-insensitive disk `ui.components.transport` and
 *  `ui.components.Transport` shared one (weasel, 2026-12-19). */
export const renameClashesIn = (renames, computed) => {
  const ids = [...new Set(computed.flatMap((a) => [a.id, ...(a.parent ? [a.parent] : [])]))];
  const fold = (id) => id.toLowerCase();
  return Object.entries(renames).filter(([slot, name]) => name !== slot
    && ids.some((id) => id !== slot && fold(id) === fold(name) && !Object.hasOwn(renames, id)));
};

/** `computed` (scour's areas by computed id) under `renames`, sorted by id. */
const renamedAllIn = (renames, computed) => {
  const usable = usableRenamesIn(renames, computed);
  return computed.map((a) => renamedIn(usable, a)).sort((a, b) => (a.id < b.id ? -1 : 1));
};

/**
 * Scour's areas at `ref`, sorted by id: `{ id, files }`, and with arms set, the area's `target` (null for a control),
 * and on a subarea its `parent`. An area the rename table under `root` renames goes by its new id, its computed one
 * kept as `slot`, unless another area's computed id is that name (`renameClashesIn`). An area whose cut is pinned
 * (`scourCuts.mjs`, by computed id) keeps it; the rest are cut at `ref`. `renames` stands in for the table, to see the
 * areas a table not yet written would give.
 */
export const scourAreasAt = (cfg, root, ref = 'HEAD', renames = renamesIn(cfg, root)) => {
  const areas = partitionAt(cfg, root, ref);
  const arms = cfg.saturate?.subareas?.arms;
  if (!arms?.length) return renamedAllIn(renames, areas);
  const tolerance = cfg.saturate.subareas.tolerance ?? 1;
  const commit = gitIn(root)('rev-parse', '--verify', `${ref}^{commit}`);
  const pins = pinnedCutsOf(cfg);
  const key = `${root}\0${commit}\0${JSON.stringify(arms)}\0${tolerance}\0${JSON.stringify(pins)}\0${JSON.stringify(renames)}`;
  if (cache.has(key)) return cache.get(key);
  const lines = linesByFileAt(root, commit, areas.flatMap((a) => a.files));
  const out = renamedAllIn(renames, areas.flatMap((a) => {
    const target = armOf(a.id, arms);
    const runs = pins[a.id] ? pinnedRunsOf(a.files, pins[a.id]) : cutOf(a.files, lines, target, tolerance);
    if (runs.length === 1) return [{ ...a, target }];
    // A pinned part its files all left keeps its number but is no area: nothing delves or fixes an empty one.
    return runs.flatMap((files, i) => (files.length ? [{ id: subareaIdOf(a.id, i + 1), files, target, parent: a.id }] : []));
  }));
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

/** The files the scour area `id` holds at `cfg.git.main`'s tip, none when it is no area there. */
export const areaFilesAt = (cfg, root, id) => scourAreasAt(cfg, root, cfg.git.main).find((a) => a.id === id)?.files ?? [];

/** Whether the scour area `id` holds any file at `cfg.git.main`'s tip, so a drain skips an area with nothing in it. */
export const holdsFilesAt = (cfg, root, id) => areaFilesAt(cfg, root, id).length > 0;

/** `areaFilesAt`, throwing when it is none, so no delve or fix starts on an area with nothing in it. */
export const requireAreaFilesAt = (cfg, root, id) => {
  const files = areaFilesAt(cfg, root, id);
  if (!files.length) throw new Error(`${id} holds no files at ${cfg.git.main}: nothing to delve or fix there`);
  return files;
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
  const key = `lines\0${root}\0${commit}\0${JSON.stringify(cfg.saturate?.subareas ?? null)}\0${JSON.stringify(renamesIn(cfg, root))}`;
  if (cache.has(key)) return cache.get(key);
  const lines = fileLinesAt(cfg, root, commit);
  const out = Object.fromEntries(scourAreasAt(cfg, root, commit).map((a) => [a.id, a.files.reduce((n, f) => n + (lines.get(f) ?? 0), 0)]));
  if (cache.size >= 8) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
};

/** Each of scour's areas' files at `ref`, by path: its `lines`, and its `code`, those neither blank nor all comment, both
 *  from one read. Counted once per commit. */
const fileCountsAt = (cfg, root, ref) => {
  const commit = gitIn(root)('rev-parse', '--verify', `${ref}^{commit}`);
  const key = `fileLines\0${root}\0${commit}\0${JSON.stringify(cfg.saturate?.subareas ?? null)}`;
  if (cache.has(key)) return cache.get(key);
  const out = linesByFileAt(root, commit, scourAreasAt(cfg, root, commit).flatMap((a) => a.files),
    (path, body) => ({ lines: rawLinesOf(path, body), code: codeLinesOf(path, body.toString()) }));
  if (cache.size >= 8) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
};

/** The lines each of scour's areas' files holds at `ref`, by path. */
export const fileLinesAt = (cfg, root, ref = 'HEAD') => new Map([...fileCountsAt(cfg, root, ref)].map(([f, n]) => [f, n.lines]));

/** Each of scour's areas at `ref` (subareas included) by id, with its lines of code there, blanks and comments left out. */
export const areaCodeAt = (cfg, root, ref = 'HEAD') => {
  const counts = fileCountsAt(cfg, root, ref);
  return Object.fromEntries(scourAreasAt(cfg, root, ref).map((a) => [a.id, a.files.reduce((n, f) => n + (counts.get(f)?.code ?? 0), 0)]));
};

/** The project's lines of code at `ref`, blanks and comments left out, over every scour area's files. */
export const projectCodeLinesAt = (cfg, root, ref = 'HEAD') => [...fileCountsAt(cfg, root, ref).values()].reduce((sum, n) => sum + n.code, 0);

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
 * with each file's lines as `fileLines`, and its lines of code as `fileCode`.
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
    const byFile = fileCountsAt(cfg, root, commit);
    const each = (a, of) => Object.fromEntries(a.files.map((f) => [f, byFile.get(f)?.[of] ?? 0]));
    say(JSON.stringify({ commit, areas: out.map((a) => ({ ...a, fileLines: each(a, 'lines'), fileCode: each(a, 'code') })) }, null, 1));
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
