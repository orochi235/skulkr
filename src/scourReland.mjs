/**
 * A red landing's own repair (docs/scour.md "Red landings"): a fix run whose landing ended with its branch not in
 * `main` and failures left in the last gate that tested it gets a repair job on its branch, handed those failures; a
 * repair whose verify passes is put on the branch, which lands again, up to `saturate.relands` times (Mike,
 * 2026-12-08). Nothing here holds the merge lock or the fleet gate: the landing gave both up when it ended.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { excerptFor } from './capstone.mjs';
import { failedWhereIn } from './gate.mjs';
import { atLandingPriority, checkedIn, repairJob, summaryOf } from './repair.mjs';
import { guidedPatchesOf } from './scourGuideVerify.mjs';
import { verdictText } from './verify.mjs';

/** The gate to repair from, of those `onGate` heard: the last that tested `branch` and failed. */
export const redGateFor = (gates, branch) => gates.filter((g) => g.red && g.merged.includes(branch)).at(-1) ?? null;

/** The failing files and steps of the gate log at `log`, what `main` fails too already set aside; none when it is gone. */
const failingIn = (log, gate) => {
  try {
    const text = readFileSync(log, 'utf8');
    return { text, files: failedWhereIn(text, gate) };
  } catch {
    return { text: '', files: [] };
  }
};

/** `branch` rebuilt from `base` with the commits of `mbox`, left where it was when they do not apply. Answers its new tip
 *  or `{ error }`. */
const rebuild = (root, branch, base, mbox) => {
  const scratch = `${branch}-reland`;
  const tree = addWorktree(root, scratch, base, scratch);
  try {
    gitIn(tree)('am', '--3way', '--keep-cr', mbox);
    const tip = gitIn(tree)('rev-parse', 'HEAD');
    removeWorktree(root, tree);
    gitIn(root)('branch', '-f', branch, tip);
    return { tip };
  } catch (error) {
    try { gitIn(tree)('am', '--abort'); } catch { /* nothing to abort */ }
    return { error: String(error.message ?? error).split('\n').slice(0, 3).join(' ') };
  } finally {
    removeWorktree(root, tree);
    try { gitIn(root)('branch', '-D', scratch); } catch { /* gone */ }
  }
};

/**
 * Repairs `branch`, area `id`'s, for the failures of red gate `red` (`redGateFor`'s), through `ctx`'s jobs, its
 * frozen tree moved to the branch's base on `main` and back. `attempt` counts from 1. Answers what a fix run's record
 * keeps of it, `{ attempt, failures, ok, why?, commits?, verify?, costUsd }`: `ok` when the branch may land again.
 */
export const repairRedLanding = async (ctx, { root, id, branch, red, attempt }) => {
  const { cfg } = ctx;
  const { text, files } = failingIn(red.log, cfg.gate);
  const failures = files.length;
  if (!failures) return { attempt, failures, ok: false, why: 'its last gate names no failure of its own' };
  const git = gitIn(root);
  const main = cfg.git.main;
  const tip = git('rev-parse', `${branch}^{commit}`);
  const base = git('merge-base', tip, main);
  const label = `reland-${attempt}`;
  const area = { id: `${id}~${label}` };
  const dir = join(ctx.nightDir, 'jobs', area.id);
  mkdirSync(dir, { recursive: true });
  const mbox = join(dir, 'branch.mbox');
  writeFileSync(mbox, `${guidedPatchesOf(git, base, tip, main)}\n`);
  const frozen = gitIn(ctx.frozen);
  const back = { commit: ctx.commit, base: ctx.base, frozenTree: ctx.frozenTree };
  frozen('checkout', '--quiet', '--detach', base);
  const at = atLandingPriority(Object.assign(ctx, { commit: base, base, frozenTree: frozen('rev-parse', 'HEAD^{tree}') }));
  try {
    ctx.say(`reland ${attempt}: repairing ${branch} for its last gate's ${failures} failures (${files.slice(0, 3).join(', ')}${failures > 3 ? ', …' : ''})`);
    const run = await repairJob(at, area, { mbox, log: excerptFor(text, files), label, attempt: label, extra: files });
    const costUsd = run.usage?.costUsd ?? 0;
    const verdict = await checkedIn(at, area, run.to, run.mbox, label, files);
    const verify = summaryOf(verdict);
    ctx.say(`reland ${attempt}: repair on ${run.node}, ${run.added} commits, ${run.minutes.toFixed(1)} min; verify ${verdict.ok ? 'passed' : verdictText(verdict)}`);
    if (!verdict.ok) return { attempt, failures, ok: false, why: `its repair's verify ${verdict.timedOut ? 'timed out' : verdict.environmental ? 'was environmental' : verdict.unrun ? 'never ran' : 'failed'}`, verify, costUsd };
    // A passing verify with no commit says the failures are not the branch's alone (flaky, or a rider's): land it again as it is.
    if (!run.added) return { attempt, failures, ok: true, commits: 0, verify, costUsd };
    const rebuilt = rebuild(root, branch, base, run.mbox);
    if (rebuilt.error) return { attempt, failures, ok: false, why: `its repair did not apply: ${rebuilt.error}`, verify, costUsd };
    return { attempt, failures, ok: true, commits: run.added, verify, costUsd };
  } finally {
    frozen('checkout', '--quiet', '--detach', back.commit);
    Object.assign(ctx, back);
  }
};
