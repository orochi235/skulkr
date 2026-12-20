/**
 * `skulkr scour rename [--apply]` (docs/scour.md "Names"): moves what scour keeps under an id an area had before to the
 * id the rename table gives it now, so a name, once set, is the area's id everywhere. Bare, it lists every move;
 * `--apply` makes them, the record's part in one commit. `scour name` makes the same moves for the areas it renames.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitIn } from './batch.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { writeRegistry } from './registry.mjs';
import { liveDrainOf } from './scourCut.mjs';
import { landed as hasLanded } from './scourCycles.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { areasOfRun } from './fixRun.mjs';
import { formerIdsAt, formerNamesIn, namesFileOf, renamesIn } from './scourIds.mjs';
import { driftLinesFor, nameDriftAt } from './scourNameDrift.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { renameClashesAt, renamePlanIn, renamesPendingIn, rewrittenAt, unfrozenDefaultsAt } from './scourRenamePlan.mjs';
import { trainOf } from './scourTrain.mjs';

export const RENAME_USAGE = 'usage: skulkr scour rename [--apply]';

/** Each ledger directory in the state directory a live process holds, as `[id, lease]`. */
const heldLedgersIn = (cfg) => {
  const state = scourStateDirOf(cfg);
  if (!existsSync(state)) return [];
  return readdirSync(state, { withFileTypes: true }).filter((e) => e.isDirectory())
    .map((e) => [e.name, leaseAt(join(state, e.name, 'lock'))]).filter(([, lease]) => heldAlive(lease));
};

/** Whether `plan` (`renamePlanIn`'s) moves or rewrites `path` or anything under it. */
const touchesIn = (plan) => {
  const paths = [...plan.moves.map((m) => m.from), ...plan.rewrites.map((r) => r.path)];
  return (path) => paths.some((p) => p === path || p.startsWith(`${path}/`));
};

/** Why making `plan` (`renamePlanIn`'s) now would break something live, a line each: live work whose files it moves or
 *  rewrites. A held ledger (a delve, a fix run, a split, a guided session, paused or not) or an open guided run counts
 *  when the plan moves or rewrites its directory or a ledger it holds; a drain or the landing train, when it rewrites
 *  the state directory's own files (queues, bumps, the train), which they write. Live work on other areas never counts. */
export const renameRefusalsIn = (cfg, plan) => {
  const touches = touchesIn(plan);
  const state = scourStateDirOf(cfg);
  const sharedTouched = plan.rewrites.some((r) => dirname(r.path) === state);
  const out = [];
  for (const kind of ['delve', 'fix', 'split']) {
    const pid = liveDrainOf(cfg, kind);
    if (pid && sharedTouched) out.push(`the ${kind} drain runs (pid ${pid}), and the rename rewrites the state directory's own files`);
  }
  const train = trainOf(cfg);
  if (train && sharedTouched) out.push(`a landing runs (pid ${train.pid}, led by ${train.leader?.area ?? 'an area'}), and the rename rewrites the state directory's own files`);
  for (const run of fixRunsIn(cfg)) {
    const r = run.record;
    const areas = areasOfRun(run).map((a) => a.area);
    if (r?.guided && !r.dropped && (!r.finished || !hasLanded(r.landing)) && (touches(run.dir) || areas.some((a) => touches(join(state, a))))) out.push(`guided fix ${run.n} on ${areas.join(', ')} is open`);
  }
  for (const [id, lease] of heldLedgersIn(cfg)) if (touches(join(state, id)) || (lease.jobs && touches(join(state, lease.jobs)))) out.push(`${id} is held by a live ${lease.does ?? 'scour'} (pid ${lease.pid})`);
  return out;
};

/** The table `renames` with `defaults` frozen into it, sorted, as names.json holds it. */
const tableWith = (renames, defaults) => Object.fromEntries(Object.entries({ ...renames, ...defaults }).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Writes `value` to `path` as JSON, through a rename so no reader sees half of it. */
export const writeJsonAt = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.${process.pid}`, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(`${path}.${process.pid}`, path);
};

/**
 * Makes `plan` (`renamePlanIn`'s): rewrites its files, then moves the state directory's paths, then the landed ledgers
 * with `git mv`, and writes the registry again. Answers the record's paths that changed, relative to `root`, for the
 * caller to commit.
 */
export const applyRenamePlan = (cfg, root, plan) => {
  for (const { path, text: planned } of plan.rewrites) {
    // Read again: live work elsewhere may have appended since the plan (a delve's History line).
    const text = plan.former ? rewrittenAt(path, plan.former) : planned;
    if (text === null) continue;
    writeFileSync(`${path}.${process.pid}`, text);
    renameSync(`${path}.${process.pid}`, path);
  }
  // Deepest first, so a fix run's batch directory moves before nothing above it does.
  for (const { from, to } of [...plan.moves].sort((a, b) => b.from.length - a.from.length)) renameSync(from, to);
  const inRecord = plan.rewrites.map((r) => r.path).filter((p) => p.startsWith(`${root}/`)).map((p) => p.slice(root.length + 1));
  if (plan.landed.length === 0 && inRecord.length === 0) return [];
  const git = gitIn(root);
  for (const { from, to } of plan.landed) {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    git('mv', '--', from, to);
  }
  return [...plan.landed.map((m) => m.to), ...inRecord.filter((p) => existsSync(join(root, p))), writeRegistry(cfg, git, root)];
};

/** Throws when anything is staged under `root` already, which a commit of the record's moves would sweep in. */
export const requireNothingStaged = (root) => {
  if (gitIn(root)('diff', '--cached', '--name-only').trim()) throw new Error(`${root} has changes staged; commit or unstage them before a rename`);
};

/** Stages `paths` under `root` and commits what is staged as `message`; answers the commit, or null when nothing
 *  changed. `requireNothingStaged` first, so only these go in. */
export const commitPathsIn = (root, paths, message) => {
  const git = gitIn(root);
  if (paths.length) git('add', '-A', '--', ...paths);
  if (!git('diff', '--cached', '--name-only').trim()) return null;
  git('commit', '--quiet', '-m', message);
  return git('rev-parse', '--short=10', 'HEAD').trim();
};

const countOf = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * `skulkr scour rename [--apply]`: every move the rename table asks for, the default names it freezes first among
 * them. Bare, lists each and changes nothing; with `--apply`, refuses while anything live would see ids move under it
 * or a move's target is taken, else makes them and commits the record's part.
 * @param {any} cfg @param {string} root @param {string[]} words @param {{ apply?: boolean }} args
 * @param {(line: string) => void} say
 */
export const renameCommand = (cfg, root, words, { apply = false }, say) => {
  if (words.length) throw new Error(RENAME_USAGE);
  const renames = renamesIn(cfg, root);
  const formerNames = formerNamesIn(cfg, root);
  const defaults = unfrozenDefaultsAt(cfg, root, renames, formerIdsAt(cfg, root, renames, formerNames));
  const table = tableWith(renames, defaults);
  const clashes = renameClashesAt(cfg, root, table);
  const clashing = new Set(clashes.map(([slot]) => slot));
  const plan = renamePlanIn(cfg, root, formerIdsAt(cfg, root, Object.fromEntries(Object.entries(table).filter(([slot]) => !clashing.has(slot))), formerNames));
  for (const [slot, name] of Object.entries(defaults)) say(`freeze  ${slot} → ${name} (a default name)`);
  for (const [slot, name] of clashes) say(`clash   ${slot} → ${name}: ${name} is another area's computed id now, or one differing only in case; \`skulkr scour name ${slot} <another name>\` or \`--clear\` it`);
  for (const { from, to } of plan.moves) say(`move    ${from} → ${to}`);
  for (const { from, to } of plan.landed) say(`land    ${from} → ${to}`);
  for (const { path } of plan.rewrites) say(`rewrite ${path}`);
  for (const path of plan.conflicts) say(`taken   ${path}`);
  for (const line of driftLinesFor(nameDriftAt(cfg, root))) say(line);
  const refusals = renameRefusalsIn(cfg, plan);
  for (const why of refusals) say(`busy    ${why}`);
  say(`${countOf(Object.keys(defaults).length, 'default name')} to freeze, ${countOf(plan.moves.length, 'state path')} and ${countOf(plan.landed.length, 'landed ledger directory', 'landed ledger directories')} to move, ${countOf(plan.rewrites.length, 'file')} to rewrite`);
  if (!apply) {
    say(refusals.length || plan.conflicts.length || clashes.length ? 'not ready to apply: see busy, taken and clash above' : 'run again with --apply to make these moves');
    return { defaults, clashes, plan, refusals, applied: false };
  }
  if (clashes.length) throw new Error(`a rename would give two areas one id:\n  ${clashes.map(([slot, name]) => `${slot} → ${name}`).join('\n  ')}\nname each another way first`);
  if (refusals.length) throw new Error(`a rename now would move ids under live work:\n  ${refusals.join('\n  ')}`);
  if (plan.conflicts.length) throw new Error(`a rename would move onto paths already there:\n  ${plan.conflicts.join('\n  ')}`);
  requireNothingStaged(root);
  const file = namesFileOf(cfg);
  if (Object.keys(defaults).length) writeJsonAt(join(root, file), table);
  const paths = applyRenamePlan(cfg, root, plan);
  const sha = commitPathsIn(root, [...(Object.keys(defaults).length ? [file] : []), ...paths], `move the ledgers of ${countOf(plan.landed.length, 'renamed scour area')} to their ids`);
  say(sha ? `applied; committed at ${sha}` : 'applied; nothing in the record changed');
  return { defaults, clashes, plan, refusals, applied: true };
};

/** Throws while a rename has moves to make, so no scour command reads or writes an area under an id it has left. */
export const requireRenamed = (cfg, root, former) => {
  const pending = renamesPendingIn(cfg, root, former);
  if (pending.length) throw new Error(`${countOf(pending.length, 'area')} still keep ledgers under ids they no longer have (${pending.slice(0, 3).join(', ')}${pending.length > 3 ? ', …' : ''}); run \`skulkr scour rename\` to see the moves and \`--apply\` to make them`);
};
