/**
 * Area names (docs/scour.md "Names"): what the dashboard and the CLI show for a scour area in place of its id. Ids stay
 * the storage key everywhere; a name is a display layer over them, kept in `<record.dir>/scour/names.json` (id → name,
 * committed) and resolved back to the id wherever a command takes an area. An area with no entry may still have a
 * default name: where every chunk of a partition directory (`diagram.part1`, `diagram.part2`, …) is cut into parts,
 * their parts are numbered in one run (`diagram.part1_1 … diagram.part2_2` → `diagram_1 … diagram_4`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitIn } from './batch.mjs';
import { RULINGS } from './scourRulings.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

/** The names file, relative to the project's root. */
export const namesFileOf = (cfg) => `${cfg.record.dir}/scour/names.json`;

/** The names set by hand under `root`, id → name; `{}` with none. */
export const namedIn = (cfg, root) => {
  const path = root ? join(root, namesFileOf(cfg)) : null;
  if (!path || !existsSync(path)) return {};
  const names = JSON.parse(readFileSync(path, 'utf8'));
  return names && typeof names === 'object' ? names : {};
};

const CHUNK = /^(.*)\.part(\d+)$/;
const PART = /_(\d+)$/;

/**
 * The default names among `areas` (`scourAreasAt`'s): for each partition directory whose chunks (`<dir>.part<k>`) are
 * two or more and every one cut into parts, those parts in chunk then part order as `<dir>_1 … <dir>_n`. A directory
 * any of whose names is in `taken` keeps its ids.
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

/** Every id a name must not take at `ref`: scour's areas, the partition areas they were cut from, and each ledger's. */
const takenIdsAt = (cfg, root, areas) => {
  const dir = scourStateDirOf(cfg);
  const ledgers = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
  return new Set([...areas.flatMap((a) => [a.id, ...(a.parent ? [a.parent] : [])]), ...ledgers]);
};

/**
 * Each named area's name at `ref`, id → name: the hand-set ones under `root`, and the default ones (`defaultNamesFor`)
 * for areas with none that no id or hand-set name takes already. An id with no entry shows as itself.
 */
export const areaNamesAt = (cfg, root, ref = cfg.git.main) => {
  const named = namedIn(cfg, root);
  const areas = scourAreasAt(cfg, root, ref);
  const taken = new Set([...takenIdsAt(cfg, root, areas), ...Object.values(named)]);
  const defaults = Object.fromEntries(Object.entries(defaultNamesFor(areas, taken)).filter(([id]) => !(id in named)));
  return { ...defaults, ...named };
};

/** What `id` shows as under `names` (`areaNamesAt`'s): its name, else itself. */
export const nameOf = (names, id) => names[id] ?? id;

/** The area id `word` names under `names`, or `word` itself when it is no name. */
export const areaIdFor = (names, word) => {
  for (const [id, name] of Object.entries(names)) if (name === word) return id;
  return word;
};

/** Words a name may not be, since a scour command reads them in an area's place. */
const RESERVED = new Set(['next', 'delve', 'run', 'cut', 'split', 'fold', 'ingest', 'import', 'fix', 'queue', 'add', 'drop', 'ls', 'lanes', 'bump', 'flag', 'rule', 'land', 'report', 'rm', 'batches', 'arms', 'name', 'halt', 'guide', 'say', ...RULINGS]);

/**
 * `words` (a command's positional words) with each area name resolved to its id under `root`'s names at `main`. A word
 * that is a ledger's id, a command's word, a defect id or a path is left alone without reading the names, which costs
 * a cut of the partition.
 */
export const withAreaIds = (cfg, root, words) => {
  const dir = scourStateDirOf(cfg);
  const maybe = (w) => !RESERVED.has(w) && !/^D\d+$/.test(w) && !w.includes('/') && !existsSync(join(dir, w));
  if (!words.some(maybe)) return words;
  const names = areaNamesAt(cfg, root);
  return words.map((w) => (maybe(w) ? areaIdFor(names, w) : w));
};

/** Throws unless `name` may name `id` among `names` (`areaNamesAt`'s) and `taken` ids. */
export const requireNameable = (id, name, names, taken) => {
  if (!/^\S+$/.test(name)) throw new Error(`an area name is one word, not "${name}"`);
  if (RESERVED.has(name) || /^D\d+$/.test(name)) throw new Error(`${name} is a scour command's word, so it cannot name an area`);
  if (name !== id && taken.has(name)) throw new Error(`${name} is an area's id, so it cannot name ${id}`);
  const holder = Object.entries(names).find(([other, n]) => n === name && other !== id);
  if (holder) throw new Error(`${name} already names ${holder[0]}`);
};

const writeNamed = (cfg, root, named) => {
  const path = join(root, namesFileOf(cfg));
  mkdirSync(dirname(path), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(named).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(`${path}.${process.pid}`, `${JSON.stringify(sorted, null, 1)}\n`);
  renameSync(`${path}.${process.pid}`, path);
};

const NAME_USAGE = 'usage: skulkr scour name [<area> <name> | <area> --clear | --file <path>]';

/** The `[area, name]` pairs in a names list: one `<area> <name>` per line, blank lines and `#` comments skipped. */
export const namePairsIn = (text) =>
  text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean).map((l, i) => {
    const words = l.split(/\s+/);
    if (words.length !== 2) throw new Error(`line ${i + 1} of the names list wants "<area> <name>", not "${l}"`);
    return /** @type {[string, string]} */ (words);
  });

/**
 * `skulkr scour name [<area> <name> | <area> --clear | --file <path>]`: with no area, lists each named area; else sets
 * or clears one area's name, or sets every name `--file` lists (`namePairsIn`), each checked against the names before
 * it, all or none. The names file is committed alone, once, on the branch `root` has out. An area may be given by its
 * id or its current name.
 * @param {any} cfg
 * @param {string} root
 * @param {string[]} words
 * @param {{ clear?: boolean, file?: string }} [opts]
 * @param {(line: string) => void} [say]
 */
export const nameCommand = (cfg, root, words, { clear = false, file: list } = {}, say = (line) => console.log(line)) => {
  const names = areaNamesAt(cfg, root);
  if (words.length === 0 && !list) {
    const named = namedIn(cfg, root);
    const ids = Object.keys(names).sort();
    const width = Math.max(4, ...ids.map((id) => id.length));
    for (const id of ids) say(`${id.padEnd(width)}  ${names[id]}${id in named ? '' : '  (default)'}`);
    return names;
  }
  if (list ? words.length !== 0 || clear : clear ? words.length !== 1 : words.length !== 2) throw new Error(NAME_USAGE);
  const pairs = list ? namePairsIn(readFileSync(list, 'utf8')) : [[words[0], clear ? null : words[1]]];
  const taken = takenIdsAt(cfg, root, scourAreasAt(cfg, root, cfg.git.main));
  const before = namedIn(cfg, root);
  const named = { ...before };
  const changed = [];
  const refused = [];
  for (const [word, name] of pairs) {
    const id = areaIdFor(names, word);
    try {
      if (!taken.has(id)) throw new Error(`${word} is no scour area's id or name`);
      if (name !== null) requireNameable(id, name, names, taken);
    } catch (e) {
      refused.push(/** @type {Error} */ (e).message);
      continue;
    }
    if (name === null || name === id) delete named[id];
    else named[id] = name;
    names[id] = named[id] ?? id;
    if (named[id] !== before[id]) changed.push(named[id] ? `name ${id} ${named[id]}` : `clear ${id}'s name`);
  }
  if (refused.length === 1) throw new Error(refused[0]);
  if (refused.length > 1) throw new Error(`${refused.length} names refused, none set:\n  ${refused.join('\n  ')}`);
  if (changed.length === 0) {
    const [[word]] = pairs;
    const id = areaIdFor(names, word);
    say(list ? 'every name listed is set already' : `${id} ${named[id] ? `is named ${named[id]}` : 'has no name set'} already`);
    return areaNamesAt(cfg, root);
  }
  writeNamed(cfg, root, named);
  const file = namesFileOf(cfg);
  const git = gitIn(root);
  git('add', '--', file);
  const what = changed.length === 1 ? changed[0] : `name ${changed.length} areas`;
  git('commit', '--quiet', '--only', '-m', `${what} on scour`, '--', file);
  const sha = git('rev-parse', '--short=10', 'HEAD').trim();
  say(`${what}; committed ${file} at ${sha}`);
  return areaNamesAt(cfg, root);
};
