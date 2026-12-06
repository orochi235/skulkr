/**
 * The verify a guided fix run's batch gets at `--land` (docs/scour.md "Guided fix runs"): its commits checked as a
 * fixer's are (`checkedIn`), before the landing waits for the merge lock, so a check they fail costs the session a
 * fix rather than the landing a capstone cycle under the lock. No repair job runs: the session is the fixer.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { checkedIn, summaryOf } from './repair.mjs';
import { verdictText, verifyOf } from './verify.mjs';

/** Where `commit` left the remote's `main`; `commit` itself where there is no remote. */
const baseOf = (git, commit, cfg) => {
  try { return git('merge-base', commit, `${cfg.git.remote}/${cfg.git.main}`); } catch { return commit; }
};

/** The guided batch of `record` with a branch, newest first; undefined for none. */
const guidedBatchOf = (record) => record.batches.filter((b) => b.guided && b.branch).at(-1);

/**
 * Verifies `record`'s guided batch at its branch's tip, on `ctx`'s frozen tree moved to the batch's base and back.
 * Answers null where there is nothing to verify (no guided batch, no verify configured, or one already passed at this
 * tip); else the verdict, also kept on the batch as `verify` with the `tip` it checked.
 */
/** Where a guided branch's commits are replayed from: the batch's base `on`, or, for a branch that merged `main`, the
 *  `main` it merged, so the patches are the branch's own commits and not `main`'s. */
export const guidedBaseOf = (git, on, tip, main) => (git('rev-list', '--merges', `${on}..${tip}`) ? git('merge-base', tip, main) : on);

export const verifyGuidedBatch = async (ctx, record, runDir, id) => {
  const b = guidedBatchOf(record);
  if (!b || !verifyOf(ctx.cfg)) return null;
  const git = gitIn(ctx.root);
  const tip = git('rev-parse', `${b.branch}^{commit}`);
  if (b.verify?.ok && b.verify.tip === tip) return null;
  const back = { commit: ctx.commit, base: ctx.base, frozenTree: ctx.frozenTree };
  const frozen = gitIn(ctx.frozen);
  const on = guidedBaseOf(git, b.on, tip, ctx.cfg.git.main);
  frozen('checkout', '--quiet', '--detach', on);
  Object.assign(ctx, { commit: on, base: baseOf(git, on, ctx.cfg), frozenTree: frozen('rev-parse', 'HEAD^{tree}') });
  const area = { id: `${id}~b${b.n}`, files: [...new Set(b.defects.flatMap((d) => d.files ?? []))] };
  const label = `guided-${tip.slice(0, 10)}`;
  const dir = join(runDir, 'jobs', area.id, label);
  mkdirSync(dir, { recursive: true });
  const mbox = join(runDir, 'jobs', area.id, `${label}.mbox`);
  writeFileSync(mbox, `${git('format-patch', '--stdout', '--no-merges', `${on}..${tip}`)}\n`);
  try {
    ctx.say(`verify ${b.branch}: checking the guided commits before the landing`);
    const verdict = await checkedIn(ctx, area, dir, mbox, label);
    b.verify = { ...summaryOf(verdict), tip };
    ctx.say(`verify ${b.branch}: ${verdict.ok ? 'passed' : verdictText(verdict)}`);
    return verdict;
  } finally {
    frozen('checkout', '--quiet', '--detach', back.commit);
    Object.assign(ctx, back);
  }
};

/** Whether `verdict` refuses the landing: a failure the commits own. One that timed out or never ran lands, and the
 *  landing's preflight checks it, as for a fixer's. */
export const refusesLanding = (verdict) => Boolean(verdict && !verdict.ok && !verdict.timedOut && !verdict.unrun);
