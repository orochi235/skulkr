/**
 * `skulkr scour name` (docs/scour.md "Names"): sets an area's id going forward. The name goes into the rename table
 * (`scourIds.mjs`), the area's ledgers and state move to it (`scourRename.mjs`), and the id it had before stays readable
 * as a former id. Also where every command's area words are read as the ids they name now.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULINGS } from './scourRulings.mjs';
import { currentIdFor, formerIdsFileOf, formerIdsFrom, formerIdsIn, formerNamesIn, liveIdsAt, namesFileOf, renamesIn, slotFor } from './scourIds.mjs';
import { applyRenamePlan, commitPathsIn, renameRefusalsIn, requireNothingStaged, writeJsonAt } from './scourRename.mjs';
import { renamePlanIn, renamesPendingIn, takenIdsAt } from './scourRenamePlan.mjs';

/** `words` (a command's positional words) with each id an area had before a rename put as the id it has now. */
export const withAreaIds = (cfg, root, words) => {
  const former = formerIdsIn(cfg, root);
  return words.map((w) => currentIdFor(former, w));
};

/** Words a name may not be, since a scour command reads them in an area's place. */
const RESERVED = new Set(['next', 'delve', 'run', 'cut', 'split', 'carry', 'fold', 'ingest', 'import', 'fix', 'queue', 'add', 'drop', 'ls', 'drain', 'lanes', 'gates', 'bump', 'flag', 'rule', 'symptoms', 'land', 'report', 'scan', 'rm', 'batches', 'arms', 'areas', 'name', 'rename', 'halt', 'prune', 'guide', 'drive', 'say', 'ask', 'experiment', 'pause', 'triage', 'new', 'unsight', 'why', ...RULINGS]);

/** Throws unless `name` may become area `id`'s id, among `taken` ids (`takenIdsAt`'s). A name is a path's and a branch
 *  name's part, so it takes no `/`, and nothing scour derives from an id: `_<n>` (a part), `~b<n>` or `-b<n>` (a
 *  batch), `.<commit>` (a set-aside ledger). */
export const requireNameable = (id, name, taken) => {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..') || name.endsWith('.') || name.endsWith('.lock')) {
    throw new Error(`an area name is one word of letters, digits, '.', '_' and '-', not "${name}"`);
  }
  if (/_\d+$|-b\d+$|\.[0-9a-f]{10}$/.test(name)) throw new Error(`${name} ends as an id scour derives does, so it cannot name an area`);
  if (RESERVED.has(name) || /^D\d+$/.test(name)) throw new Error(`${name} is a scour command's word, so it cannot name an area`);
  if (name !== id && taken.has(name)) throw new Error(`${name} is an area's id, or was one, so it cannot name ${id}`);
  // A ledger's directory is named by its id, so on a case-insensitive disk ids differing only in case share one.
  const twin = [...taken].find((t) => t !== id && t !== name && t.toLowerCase() === name.toLowerCase());
  if (twin) throw new Error(`${name} differs from ${twin}, an area's id or a former one, only in case, so it cannot name ${id}: their ledgers would share a directory`);
};

const NAME_USAGE = 'usage: skulkr scour name [<area> <name> | <area> --clear | --file <path>]';

/** The `[area, name]` pairs in a names list: one `<area> <name>` per line, blank lines and `#` comments skipped. */
export const namePairsIn = (text) =>
  text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean).map((l, i) => {
    const words = l.split(/\s+/);
    if (words.length !== 2) throw new Error(`line ${i + 1} of the names list wants "<area> <name>", not "${l}"`);
    return /** @type {[string, string]} */ (words);
  });

/** `renames` and `formerNames` with area `from` (its id now, computed as `slot`) going by `to` instead: `from` becomes a
 *  former id unless it is the computed one, which the table keeps, and `to` is no former id any more. */
const withRename = ({ renames, formerNames }, slot, from, to) => {
  const r = { ...renames };
  const f = { ...formerNames };
  if (to === slot) delete r[slot];
  else r[slot] = to;
  if (from !== slot) f[from] = to;
  for (const [old, next] of Object.entries(f)) if (next === from) f[old] = to;
  delete f[to];
  return { renames: r, formerNames: f };
};

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * `skulkr scour name [<area> <name> | <area> --clear | --file <path>]`: with no area, lists each renamed area by its
 * computed id; else gives one area a new id, clears it back to its computed one, or renames every area `--file` lists
 * (`namePairsIn`), each checked against the names before it, all or none. The area's ledgers and state move with it,
 * refused while anything live holds scour's state; the table and the moved ledgers are committed together, once, on the
 * branch `root` has out. An area may be given by any id it has had.
 * @param {any} cfg
 * @param {string} root
 * @param {string[]} words
 * @param {{ clear?: boolean, file?: string }} [opts]
 * @param {(line: string) => void} [say]
 */
export const nameCommand = (cfg, root, words, { clear = false, file: list } = {}, say = (line) => console.log(line)) => {
  const renames = renamesIn(cfg, root);
  if (words.length === 0 && !list) {
    const slots = Object.keys(renames).sort();
    const width = Math.max(4, ...slots.map((s) => s.length));
    for (const slot of slots) say(`${slot.padEnd(width)}  ${renames[slot]}`);
    return renames;
  }
  if (list ? words.length !== 0 || clear : clear ? words.length !== 1 : words.length !== 2) throw new Error(NAME_USAGE);
  const pairs = list ? namePairsIn(readFileSync(list, 'utf8')) : [[words[0], clear ? null : words[1]]];
  const before = { renames, formerNames: formerNamesIn(cfg, root) };
  // The areas' ids as the names go on, so no live id is read or kept as a former one.
  const live = liveIdsAt(cfg, root, renames);
  const formerBefore = formerIdsFrom(before.renames, before.formerNames, live);
  const taken = takenIdsAt(cfg, root, renames, formerBefore);
  let after = before;
  const changed = [];
  const refused = [];
  for (const [word, name] of pairs) {
    const id = currentIdFor(formerIdsFrom(after.renames, after.formerNames, live), word);
    const slot = slotFor(after.renames, id);
    try {
      if (!taken.has(id) && !Object.values(after.renames).includes(id)) throw new Error(`${word} is no scour area's id`);
      if (name !== null) requireNameable(id, name, taken);
    } catch (e) {
      refused.push(/** @type {Error} */ (e).message);
      continue;
    }
    const to = name ?? slot;
    if (to === id) continue;
    after = withRename(after, slot, id, to);
    live.delete(id);
    live.add(to);
    taken.add(to);
    changed.push(name === null ? `clear ${slot}'s name` : `name ${id} ${to}`);
  }
  if (refused.length === 1) throw new Error(refused[0]);
  if (refused.length > 1) throw new Error(`${refused.length} names refused, none set:\n  ${refused.join('\n  ')}`);
  if (changed.length === 0) {
    say(list ? 'every name listed is set already' : `${words[0]} ${clear ? 'has no name set' : `is named ${words[1]}`} already`);
    return renames;
  }
  // While a rename has moves to make, the table changes alone; `scour rename` makes every move at once.
  const pending = renamesPendingIn(cfg, root, formerBefore).length > 0;
  after = { ...after, formerNames: Object.fromEntries(Object.entries(after.formerNames).filter(([old]) => !live.has(old))) };
  const plan = pending ? { moves: [], landed: [], rewrites: [], conflicts: [] } : renamePlanIn(cfg, root, formerIdsFrom(after.renames, after.formerNames, live));
  const busy = plan.moves.length || plan.landed.length ? renameRefusalsIn(cfg, plan) : [];
  if (busy.length) throw new Error(`renaming now would move ids under live work:\n  ${busy.join('\n  ')}`);
  if (plan.conflicts.length) throw new Error(`renaming would move onto paths already there:\n  ${plan.conflicts.join('\n  ')}`);
  requireNothingStaged(root);
  writeJsonAt(join(root, namesFileOf(cfg)), sorted(after.renames));
  const formerFile = Object.keys(after.formerNames).length || Object.keys(before.formerNames).length ? [formerIdsFileOf(cfg)] : [];
  if (formerFile.length) writeJsonAt(join(root, formerIdsFileOf(cfg)), sorted(after.formerNames));
  const paths = [namesFileOf(cfg), ...formerFile, ...applyRenamePlan(cfg, root, plan)];
  const what = changed.length === 1 ? changed[0] : `name ${changed.length} areas`;
  const sha = commitPathsIn(root, paths, `${what} on scour`);
  say(`${what}; committed ${namesFileOf(cfg)} at ${sha}${plan.moves.length ? `, moving ${plan.moves.length} state paths` : ''}${pending ? '; run `skulkr scour rename` to move what scour keeps under former ids' : ''}`);
  return after.renames;
};
