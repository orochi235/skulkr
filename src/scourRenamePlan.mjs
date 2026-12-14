/**
 * What `skulkr scour rename` moves (docs/scour.md "Names"): everything scour keeps under an id an area had before the
 * rename table gave it another, read from disk and nothing changed. `scourRename.mjs` refuses or applies it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renameClashesIn, scourAreasAt } from './scourAreas.mjs';
import { currentIdFor, slotFor } from './scourIds.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

/** What follows an id in a name derived from it: a set-aside ledger's commit, a batch's `~b<n>`, a batch area's `-b<n>`. */
const DERIVED = /^(.+?)(\.[0-9a-f]{10}(?:-\d+)?|~b\d+|-b\d+)$/;

/** `word` with the former id it is, or that a name derived from it leads with, put as the id it has now (`former`,
 *  `formerIdsIn`'s); else `word`. */
export const renamedWordFor = (former, word) => {
  if (Object.hasOwn(former, word)) return former[word];
  const m = DERIVED.exec(word);
  return m && Object.hasOwn(former, m[1]) ? `${former[m[1]]}${m[2]}` : word;
};

/** Keys whose values are prose, commits, paths or branch names: a past fact, never an area id to move. */
const TEXT = new Set(['claim', 'where', 'scenario', 'why', 'report', 'message', 'subject', 'branch', 'sha', 'commit', 'base', 'tree', 'root', 'line', 'text', 'files', 'cause', 'says', 'note', 'landing', 'firstArea', 'aliases']);

/** `value` (parsed JSON) with every key and string that is a former id under `former`, or leads a name derived from one,
 *  put as its id now. A ledger whose area moves keeps the id it had as `firstArea`, which its registry ids are made
 *  from; a guided batch keeps it among `aliases`, which its commits' trailers may name it by. */
export const withIdsRenamed = (value, former) => {
  if (Array.isArray(value)) return value.map((v) => withIdsRenamed(v, former));
  if (typeof value === 'string') return renamedWordFor(former, value);
  if (!value || typeof value !== 'object') return value;
  const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [renamedWordFor(former, k), TEXT.has(k) ? v : withIdsRenamed(v, former)]));
  if (typeof value.area === 'string' && out.area !== value.area) {
    if (Array.isArray(value.occasions) && Array.isArray(value.defects)) out.firstArea ??= value.area;
    if (Array.isArray(value.ids) && typeof value.branch === 'string') {
      const { name, ...rest } = out;
      return { ...rest, aliases: [...new Set([...(value.aliases ?? []), value.area, ...(name && name !== out.area ? [name] : [])])].sort() };
    }
  }
  return out;
};

const entriesIn = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []);

/** The JSON files in `dir` itself (`.json`, and `.jsonl` a line each), as paths. */
const jsonFilesIn = (dir) => entriesIn(dir).filter((e) => e.isFile() && /\.jsonl?$/.test(e.name)).map((e) => join(dir, e.name));

/** `path`'s text with its ids renamed, or null where nothing changes or it does not parse. */
export const rewrittenAt = (path, former) => {
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  // Written back in the layout it was read in: on one line, or indented by one space or two.
  const indent = !text.trim().includes('\n') ? undefined : /^[{[]\n {2}\S/.test(text) ? 2 : 1;
  try {
    const out = path.endsWith('.jsonl')
      ? `${text.split('\n').filter((l) => l.trim()).map((l) => JSON.stringify(withIdsRenamed(JSON.parse(l), former))).join('\n')}\n`
      : `${JSON.stringify(withIdsRenamed(JSON.parse(text), former), null, indent)}\n`;
    return out.trim() === text.trim() ? null : out;
  } catch { return null; }
};

/** Files the state directory keeps by computed id, which a rename leaves alone. */
const KEPT = new Set(['cuts.json']);
const LOG = /^(delve|fix|spot|land)-(.+)\.log$/;
const RUN = /^fix-\d+$/;

/**
 * Every move and rewrite `former` asks of `cfg`'s state and of the record under `root`:
 * - `moves`: `{ from, to }` absolute paths in the state directory: ledger directories (set-aside ones too), area logs,
 *   and fix runs' per-batch directories;
 * - `landed`: `{ from, to }` landed ledger directories, relative to `root`;
 * - `rewrites`: `{ path, text }` JSON files whose ids change, at their paths before any move;
 * - `conflicts`: moves whose target is there already;
 * - `former`, as given, so each rewrite is read again as it is made.
 */
export const renamePlanIn = (cfg, root, former) => {
  const state = scourStateDirOf(cfg);
  const moves = [];
  const rewrites = [];
  const rewrite = (path) => {
    const text = rewrittenAt(path, former);
    if (text !== null) rewrites.push({ path, text });
  };
  for (const e of entriesIn(state)) {
    const at = join(state, e.name);
    if (e.isFile()) {
      const log = LOG.exec(e.name);
      const to = log && renamedWordFor(former, log[2]);
      if (log && to !== log[2]) moves.push({ from: at, to: join(state, `${log[1]}-${to}.log`) });
      else if (!KEPT.has(e.name) && /\.jsonl?$/.test(e.name)) rewrite(at);
      continue;
    }
    if (!e.isDirectory()) continue;
    if (RUN.test(e.name)) {
      for (const f of jsonFilesIn(at)) rewrite(f);
      for (const sub of ['jobs', 'areas']) {
        for (const j of entriesIn(join(at, sub)).filter((x) => x.isDirectory())) {
          for (const f of jsonFilesIn(join(at, sub, j.name))) rewrite(f);
          const to = renamedWordFor(former, j.name);
          if (to !== j.name) moves.push({ from: join(at, sub, j.name), to: join(at, sub, to) });
        }
      }
      continue;
    }
    for (const f of jsonFilesIn(at)) rewrite(f);
    const to = renamedWordFor(former, e.name);
    if (to !== e.name) moves.push({ from: at, to: join(state, to) });
  }
  const landed = [];
  for (const dir of ['scour', 'saturation']) {
    const rel = `${cfg.record.dir}/${dir}`;
    for (const e of entriesIn(join(root, rel)).filter((x) => x.isDirectory() && !RUN.test(x.name))) {
      for (const c of entriesIn(join(root, rel, e.name)).filter((x) => x.isDirectory())) rewrite(join(root, rel, e.name, c.name, 'ledger.json'));
      const to = currentIdFor(former, e.name);
      if (to !== e.name) landed.push({ from: `${rel}/${e.name}`, to: `${cfg.record.dir}/scour/${to}` });
    }
  }
  const conflicts = [...moves.map((m) => m.to), ...landed.map((m) => join(root, m.to))].filter((p) => existsSync(p));
  return { moves, landed, rewrites, conflicts, former };
};

/** Whether any ledger, landed or not, still sits under a former id: what a rename has yet to move. Cheap: a stat per
 *  former id. */
export const renamesPendingIn = (cfg, root, former) => Object.keys(former).filter((old) =>
  existsSync(join(scourStateDirOf(cfg), old)) || existsSync(join(root, cfg.record.dir, 'scour', old)));

const CHUNK = /^(.*)\.part(\d+)$/;
const PART = /_(\d+)$/;

/**
 * The names scour gave by default before names were ids, frozen by the rename, by computed id: for each partition
 * directory whose chunks (`<dir>.part<k>`) are two or more and every one cut into parts, those parts in chunk then part
 * order as `<dir>_1 … <dir>_n`. `areas` are `{ id, parent }` by computed id; a directory any of whose names is in
 * `taken` keeps its ids.
 */
export const defaultNamesFor = (areas, taken = new Set()) => {
  const dirs = new Map();
  for (const a of areas) {
    const m = (a.parent ?? a.id).match(CHUNK);
    if (!m) continue;
    if (!dirs.has(m[1])) dirs.set(m[1], []);
    dirs.get(m[1]).push({ id: a.id, split: Boolean(a.parent), chunk: Number(m[2]), part: a.parent ? Number(a.id.match(PART)[1]) : 0 });
  }
  const out = /** @type {Record<string, string>} */ ({});
  for (const [dir, parts] of dirs) {
    if (new Set(parts.map((p) => p.chunk)).size < 2 || !parts.every((p) => p.split)) continue;
    const named = parts.sort((x, y) => x.chunk - y.chunk || x.part - y.part).map((p, i) => [p.id, `${dir}_${i + 1}`]);
    if (named.some(([, name]) => taken.has(name))) continue;
    Object.assign(out, Object.fromEntries(named));
  }
  return out;
};

/** Every id an area's new name must not take at `main`: scour's areas, by id and computed id, the partition areas they
 *  were cut from, each ledger directory's, and every former id. */
export const takenIdsAt = (cfg, root, renames, former) => {
  const areas = scourAreasAt(cfg, root, cfg.git.main);
  const ledgers = entriesIn(scourStateDirOf(cfg)).filter((e) => e.isDirectory()).map((e) => e.name);
  return new Set([
    ...areas.flatMap((a) => [a.id, a.slot ?? a.id, ...(a.parent ? [a.parent, slotFor(renames, a.parent)] : [])]),
    ...ledgers, ...Object.keys(former),
  ]);
};

/** The default names (`defaultNamesFor`) at `main` the rename table under `root` lacks, which a rename freezes into it. */
export const unfrozenDefaultsAt = (cfg, root, renames, former) => {
  const areas = scourAreasAt(cfg, root, cfg.git.main).map((a) => ({ id: a.slot ?? a.id, ...(a.parent ? { parent: slotFor(renames, a.parent) } : {}) }));
  const taken = new Set([...takenIdsAt(cfg, root, renames, former), ...Object.values(renames)]);
  return Object.fromEntries(Object.entries(defaultNamesFor(areas, taken)).filter(([slot]) => !Object.hasOwn(renames, slot)));
};

/** The renames in `renames` whose name another area at `main` has come to have as its computed id (`renameClashesIn`):
 *  scour keeps that area's id, and the renamed one goes by its computed id until its name changes. */
export const renameClashesAt = (cfg, root, renames) => renameClashesIn(renames, scourAreasAt(cfg, root, cfg.git.main)
  .map((a) => ({ id: a.slot ?? a.id, ...(a.parent ? { parent: slotFor(renames, a.parent) } : {}) })));
