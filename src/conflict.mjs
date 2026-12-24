/**
 * Conflict repair (README "batch" step): a branch whose merge into the batch conflicts is merged in a scratch worktree
 * of the batch's tip with git's markers left in, and that state, as one commit, goes to a repair job told to resolve
 * the markers keeping both sides' intent. Its commits are verified as a repair's are; a passing resolution is kept as
 * a patch from the marked state, which merges the branch into the batch, and into a rebuilt batch while it still applies.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { addWorktree, gitIn, mergeIn, removeWorktree } from './batch.mjs';
import { brief, fill, projectVars } from './brief.mjs';
import { JOB_IN } from './config.mjs';
import { atLandingPriority, checkedIn, repairJob, summaryOf } from './repair.mjs';
import { verdictText, verifyOf } from './verify.mjs';

/** git in `cwd`, its output untrimmed, for a patch. */
const patchIn = (cwd) => gitIn(cwd, { trim: false });

const BOT = ['-c', 'user.name=skulkr', '-c', 'user.email=skulkr@localhost'];
const tryGit = (git, ...args) => {
  try {
    return { ok: true, out: git(...args) };
  } catch (error) {
    return { ok: false, out: String(error.stderr || error.message) };
  }
};

/** The merge commit message a batch gives `branch`. */
export const mergeMessage = (branch, batchName) => `Merge branch '${branch}' into ${batchName}`;

const MARKER = /^(?:<{7}|>{7})(?: |$)/m;
/** Which of `paths` in the checkout at `tree` still hold a conflict marker. */
export const markedIn = (tree, paths) => paths.filter((p) => {
  try {
    return MARKER.test(readFileSync(join(tree, p), 'utf8'));
  } catch {
    return false;
  }
});

/**
 * `branch` merged onto the tip of the batch checked out at `batchTree`, in a scratch worktree beside it, its conflicts
 * staged with their markers and committed on the tip as one plain commit, `snapshot`. Answers `{ tree, tip, snapshot,
 * paths, mbox }`, `mbox` that commit as a patch at `mboxPath`, with the scratch worktree back at the tip; `{ clean }`
 * when the merge no longer conflicts; or `{ error }`. The caller removes `tree`.
 */
export const markConflicts = (root, { batchTree, branch, name, mboxPath }) => {
  const tip = gitIn(batchTree)('rev-parse', 'HEAD');
  const tree = addWorktree(root, `${name}-conflict`, tip);
  const git = gitIn(tree);
  const run = mergeIn(git, ['--no-ff', '--no-commit', branch]);
  if (!run.conflict) {
    tryGit(git, 'merge', '--abort');
    return run.ok ? { tree, clean: true } : { tree, error: run.error };
  }
  git('add', '-A', '--', ...run.conflict);
  const snapshot = git(...BOT, 'commit-tree', git('write-tree'), '-p', tip, '-m', `${mergeMessage(branch, 'the batch')}, its conflicts marked`);
  tryGit(git, 'merge', '--abort');
  git('reset', '-q', '--hard', tip);
  mkdirSync(join(mboxPath, '..'), { recursive: true });
  writeFileSync(mboxPath, git('format-patch', '--binary', '--stdout', `${tip}..${snapshot}`));
  return { tree, tip, snapshot, paths: run.conflict, mbox: mboxPath };
};

/**
 * The resolution in `mbox`, the marked commit and the commits a repair made on it, as a patch from the marked state:
 * applied in the scratch worktree `tree` at the tip it was marked on. Answers `{ patch }`, or `{ error }` where it does
 * not apply or leaves a marker in one of `paths`.
 */
export const resolutionIn = (tree, mbox, paths) => {
  const git = gitIn(tree);
  const tip = git('rev-parse', 'HEAD');
  const am = tryGit(git, ...BOT, 'am', '-q', '--3way', '--keep-cr', mbox);
  if (!am.ok) {
    tryGit(git, 'am', '--abort');
    return { error: `the repair's commits did not apply: ${am.out.split('\n').find(Boolean) ?? ''}` };
  }
  const commits = git('rev-list', '--reverse', `${tip}..HEAD`).split('\n').filter(Boolean);
  if (commits.length < 2) return { error: 'the repair committed nothing' };
  const marked = markedIn(tree, paths);
  if (marked.length) return { error: `conflict markers left in ${marked.join(', ')}` };
  return { patch: patchIn(tree)('diff', '--binary', commits[0], 'HEAD') };
};

/** The paths each union resolution (by patch) settled, so a rebuilt batch reusing it keeps its trailer. */
const unionMerged = new Map();

/** `message` with a `Union-merged:` trailer naming `paths`, for review later (`git log --grep '^Union-merged:'`): a
 *  union keeps both sides' lines, so a duplicated or contradictory line can survive it. */
export const withUnionTrailer = (message, paths) => (paths?.length ? `${message}\n\nUnion-merged: ${paths.join(', ')}` : message);

/** Appends a union merge to `<state>/scour/union-merges.jsonl`; past 1 MB it keeps its newer half. */
const noteUnion = (cfg, entry) => {
  const file = join(cfg.state, 'scour', 'union-merges.jsonl');
  try {
    mkdirSync(dirname(file), { recursive: true });
    if (existsSync(file) && statSync(file).size > 1_000_000) {
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      writeFileSync(file, `${lines.slice(Math.floor(lines.length / 2)).join('\n')}\n`);
    }
    appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch { /* a note, never a reason to fail a merge */ }
};

/** Prose a union merge can settle: a conflict confined to these keeps both sides' lines with no repair job. */
const UNION = /\.md$/;

/**
 * The resolution of `marked`'s conflicts (`markConflicts`'s) as a patch from its marked state, each path's both sides
 * kept by `git merge-file --union`, when every conflicted path is Markdown that both sides still hold; else null.
 */
export const unionResolution = (root, marked, branch) => {
  if (!marked.paths.length || !marked.paths.every((p) => UNION.test(p))) return null;
  const git = gitIn(marked.tree);
  const base = gitIn(root)('merge-base', marked.tip, branch);
  const blob = (rev, path) => tryGit(git, 'show', `${rev}:${path}`);
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-union-'));
  try {
    git('checkout', '-q', '--detach', marked.snapshot);
    for (const path of marked.paths) {
      const sides = [marked.tip, base, branch].map((rev) => blob(rev, path));
      if (!sides.every((s) => s.ok)) return null;
      const files = sides.map((s, k) => {
        const f = join(dir, `${k}`);
        writeFileSync(f, s.out.endsWith('\n') ? s.out : `${s.out}\n`);
        return f;
      });
      writeFileSync(join(marked.tree, path), `${git('merge-file', '--union', '-p', ...files)}\n`);
    }
    git('add', '--', ...marked.paths);
    return { patch: patchIn(marked.tree)('diff', '--cached', '--binary', marked.snapshot) };
  } finally {
    tryGit(git, 'reset', '-q', '--hard', marked.tip);
    rmSync(dir, { recursive: true, force: true });
  }
};

/** `patch` applied to the index and working tree of `git`'s checkout; an empty one changes nothing. */
const applyPatch = (git, patch) => {
  if (!patch.trim()) return { ok: true };
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-resolution-'));
  try {
    const file = join(dir, 'resolution.patch');
    writeFileSync(file, patch.endsWith('\n') ? patch : `${patch}\n`);
    return tryGit(git, 'apply', '--index', '--binary', '--whitespace=nowarn', file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * Merges `branch` into the batch checked out at `tree` with `patch` (`resolutionIn`'s) laid over its conflicts, and
 * commits the merge with `message`. Answers `{ ok: true }`, or `{ ok: false, why }` with the batch left as it was.
 */
export const mergeResolved = (tree, { branch, message, patch }) => {
  const git = gitIn(tree);
  const run = mergeIn(git, ['--no-ff', '--no-commit', '-m', message, branch]);
  if (run.error) return { ok: false, why: run.error };
  const fail = (why) => {
    tryGit(git, 'merge', '--abort');
    return { ok: false, why };
  };
  if (run.conflict) {
    git('add', '-A', '--', ...run.conflict);
    const applied = applyPatch(git, patch);
    if (!applied.ok) return fail(`its resolution no longer applies: ${applied.out.split('\n').find(Boolean) ?? ''}`);
    const marked = markedIn(tree, run.conflict);
    if (marked.length) return fail(`conflict markers left in ${marked.join(', ')}`);
  }
  const done = tryGit(git, 'commit', '-q', '--no-verify', '--no-edit');
  return done.ok ? { ok: true } : fail(done.out.split('\n').find(Boolean) ?? 'the merge did not commit');
};

/**
 * Conflict repairs through `ctx`'s jobs: `(branch, { batch, paths, label })` marks `branch`'s merge into `batch`, runs
 * a repair job on it from a scratch worktree at the batch's tip (that tip its frozen tree, and its baseline), and
 * verifies what it committed. `underLock`, asked for while the landing holds the merge lock, it is refused rather than
 * waiting while its account is held near a limit. Answers `{ ok, patch?, why?, verify? }`.
 */
export const conflictRepairer = (landing, { root }) => async (branch, { batch, label, underLock = false }) => {
  const ctx = { ...atLandingPriority(landing), refuseHeld: underLock };
  const { cfg, nightDir } = ctx;
  const id = cfg.names.idOf(branch);
  const area = { id };
  const mboxPath = join(nightDir, 'areas', id, `${label}.mbox`);
  const marked = markConflicts(root, { batchTree: batch.tree, branch, name: batch.name.replace(/\//g, '-'), mboxPath });
  try {
    if (marked.error) return { ok: false, why: marked.error };
    if (marked.clean) return { ok: false, why: 'it merges cleanly now' };
    const union = unionResolution(root, marked, branch);
    if (union) {
      ctx.say(`repair ${id} conflict: ${marked.paths.join(', ')} merged keeping both sides' lines, with no repair job`);
      noteUnion(ctx.cfg, { at: new Date().toISOString(), branch, batch: batch.name, paths: marked.paths });
      return { ok: true, patch: union.patch, union: marked.paths, verify: { conflict: true, union: true } };
    }
    const git = gitIn(marked.tree);
    const sub = { ...ctx, frozen: marked.tree, frozenTree: git('rev-parse', `${marked.tip}^{tree}`), baseline: new Map() };
    const inDir = join(marked.tree, JOB_IN, id);
    mkdirSync(inDir, { recursive: true });
    const commit = ctx.commit;
    writeFileSync(join(inDir, 'ours.patch'), patchIn(root)('diff', commit, marked.tip, '--', ...marked.paths));
    writeFileSync(join(inDir, 'theirs.patch'), patchIn(root)('diff', `${gitIn(root)('merge-base', commit, branch)}`, branch, '--', ...marked.paths));
    const paths = marked.paths.map((p) => `\`${p}\``).join(', ');
    const prompt = fill(brief(cfg, 'conflict'), {
      ...projectVars(cfg, 'conflict'), round: ctx.round, area: id, branch, batch: batch.name, paths,
      command: verifyOf(cfg)?.command ?? '', ours: `${JOB_IN}/${id}/ours.patch`, theirs: `${JOB_IN}/${id}/theirs.patch`,
    });
    const run = await repairJob(sub, area, {
      mbox: marked.mbox, log: `merging ${branch} into ${batch.name} conflicts in ${marked.paths.join(', ')}\n`, label, attempt: label,
      extra: marked.paths, prompt, role: 'conflict', about: `Resolves the merge conflict between ${cfg.names.roundWords(ctx.round)}'s ${branch} and ${batch.name}.`,
    });
    if (run.held) return { ok: false, why: underLock ? 'its account is held near a limit, and a wait would keep the merge lock from other landings' : 'the run ended while its account was held near a limit' };
    const verdict = await checkedIn(sub, area, run.to, run.mbox, `repair-${label}`, marked.paths);
    ctx.say(`repair ${id} conflict on ${run.node}: ${run.added} commits, ${run.minutes.toFixed(1)} min; verify ${verdict.ok ? 'passed' : verdictText(verdict)}`);
    const verify = { ...summaryOf(verdict), conflict: true };
    if (!verdict.ok) return { ok: false, why: `its resolution failed verify (${verdictText(verdict)})`, verify };
    if (!existsSync(run.mbox)) return { ok: false, why: 'the repair handed back no commits', verify };
    const resolved = resolutionIn(marked.tree, run.mbox, marked.paths);
    return resolved.error ? { ok: false, why: resolved.error, verify } : { ok: true, patch: resolved.patch, verify };
  } finally {
    if (marked.tree) removeWorktree(root, marked.tree);
  }
};

/**
 * Tries to merge each of `made`'s `conflicted` branches into its batch: with the resolution an earlier build kept in
 * `kept` (branch → patch) while it still applies, else with a conflict repair, `resolve`, each started only while
 * `mayRepair()` answers ''. A branch merged this way moves to `made.merged` and is answered; the rest stay in
 * `made.conflicted`, each given `repair`, why its repair did not merge it.
 */
export const resolveConflicts = async ({ made, kept, resolve, mayRepair = () => '', underLock = false, say }) => {
  const merged = [];
  for (const out of [...made.conflicted]) {
    const { branch } = out;
    const message = mergeMessage(branch, made.name);
    const earlier = kept.get(branch);
    if (earlier && mergeResolved(made.tree, { branch, message: withUnionTrailer(message, unionMerged.get(earlier)), patch: earlier }).ok) {
      say(`batch: ${branch} merged with the resolution of its conflict kept from an earlier build`);
    } else {
      const why = mayRepair();
      if (why) {
        say(`batch: conflict repair of ${branch} not started, ${why}`);
        out.repair = 'not started';
        continue;
      }
      const tip = gitIn(made.tree)('rev-parse', 'HEAD');
      let got;
      try {
        got = await resolve(branch, { batch: made, paths: out.paths, label: `conflict-${tip.slice(0, 10)}`, underLock });
      } catch (error) {
        got = { ok: false, why: `crashed: ${error.message ?? error}` };
      }
      if (got.ok && got.union) unionMerged.set(got.patch, got.union);
      const into = got.ok ? mergeResolved(made.tree, { branch, message: withUnionTrailer(message, got.union), patch: got.patch }) : { ok: false, why: got.why };
      if (!into.ok) {
        say(`batch: conflict repair of ${branch} failed: ${into.why}`);
        out.repair = 'failed';
        continue;
      }
      kept.set(branch, got.patch);
      say(`batch: ${branch} merged after a conflict repair of ${out.paths.join(', ')}`);
    }
    made.conflicted = made.conflicted.filter((c) => c !== out);
    made.merged.push(branch);
    merged.push(branch);
  }
  return merged;
};
