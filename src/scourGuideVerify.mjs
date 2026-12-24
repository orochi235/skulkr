/**
 * The verify a guided fix run's batch gets at `--land` (docs/scour.md "Guided fix runs"): its commits checked as a
 * fixer's are (`checkedIn`), before the landing waits for the merge lock, so a check they fail costs the session a
 * fix rather than the landing a capstone cycle under the lock. No repair job runs: the session is the fixer.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { areaOf, batchesOfRecord } from './fixRun.mjs';
import { checkedIn, summaryOf } from './repair.mjs';
import { verdictText, verifyOf } from './verify.mjs';

/** Where `commit` left the remote's `main`; `commit` itself where there is no remote. */
const baseOf = (git, commit, cfg) => {
  try { return git('merge-base', commit, `${cfg.git.remote}/${cfg.git.main}`); } catch { return commit; }
};

/** The guided batch of `record` with a branch, newest first; undefined for none. */
const guidedBatchOf = (record, id) => areaOf(record, id).batches.filter((b) => b.guided && b.branch).at(-1);

/** Where a guided branch's commits are replayed from: the batch's base `on`, or, for a branch that merged `main`, the
 *  `main` it merged, so the patches are the branch's own commits and not `main`'s. */
export const guidedBaseOf = (git, on, tip, main) => (git('rev-list', '--merges', `${on}..${tip}`) ? git('merge-base', tip, main) : on);

/** The patches a guided branch is verified as, replayed on `guidedBaseOf`'s base: its own commits, or, for a branch that
 *  merged `main`, one commit of its tip's tree, since a commit from before a merge whose conflicts it resolved does not
 *  apply on the `main` it merged (fix 332, 2026-12-07). */
export const guidedPatchesOf = (git, on, tip, main) => {
  if (!git('rev-list', '--merges', `${on}..${tip}`)) return git('format-patch', '--stdout', '--no-merges', `${on}..${tip}`);
  const base = git('merge-base', tip, main);
  const squash = git('-c', 'user.name=skulkr', '-c', 'user.email=skulkr@localhost', 'commit-tree', `${tip}^{tree}`, '-p', base,
    '-m', `the guided commits of ${tip.slice(0, 10)}, past the main they merged`);
  return git('format-patch', '--stdout', `${base}..${squash}`);
};

/**
 * Verifies `record`'s guided batch at its branch's tip, on `ctx`'s frozen tree moved to the batch's base and back.
 * Answers null where there is nothing to verify (no guided batch, no verify configured, or one already passed at this
 * tip); else the verdict, also kept on the batch as `verify` with the `tip` it checked. The run's stage is `verifying`
 * meanwhile (`ctx.setStage`).
 */
export const verifyGuidedBatch = async (ctx, record, runDir, id, attempt = 1) => {
  const b = guidedBatchOf(record, id);
  if (!b || !verifyOf(ctx.cfg)) return null;
  const git = gitIn(ctx.root);
  const tip = git('rev-parse', `${b.branch}^{commit}`);
  if (b.verify?.ok && b.verify.tip === tip) return null;
  ctx.setStage?.('verifying');
  const back = { commit: ctx.commit, base: ctx.base, frozenTree: ctx.frozenTree };
  const frozen = gitIn(ctx.frozen);
  // Batches stack, each on the last one's tip, so the run's first guided batch's base starts every guided commit.
  const own = areaOf(record, id).batches.filter((x) => x.guided && x.branch);
  const on = guidedBaseOf(git, own[0].on, tip, ctx.cfg.git.main);
  frozen('checkout', '--quiet', '--detach', on);
  Object.assign(ctx, { commit: on, base: baseOf(git, on, ctx.cfg), frozenTree: frozen('rev-parse', 'HEAD^{tree}') });
  // A guided group's branch carries its other areas' fixes too: its record's other areas, or an old group's `groupFiles`.
  const files = batchesOfRecord(record).filter((x) => x.guided && x.branch).flatMap((x) => x.defects.flatMap((d) => d.files ?? []));
  const area = { id: `${id}~b${b.n}`, files: [...new Set([...files, ...(record.groupFiles ?? [])])] };
  // A tip whose verify failed before gets a fresh job name, so the runner reruns it rather than reusing the failed job.
  const round = (b.verify?.tip === tip ? (b.verify.round ?? 1) : 0) + attempt;
  const label = `guided-${tip.slice(0, 10)}${round > 1 ? `-r${round}` : ''}`;
  const dir = join(runDir, 'jobs', area.id, label);
  mkdirSync(dir, { recursive: true });
  const mbox = join(runDir, 'jobs', area.id, `${label}.mbox`);
  writeFileSync(mbox, `${guidedPatchesOf(git, own[0].on, tip, ctx.cfg.git.main)}\n`);
  try {
    ctx.say(`verify ${b.branch}: checking the guided commits before the landing`);
    const verdict = await checkedIn(ctx, area, dir, mbox, label);
    b.verify = { ...summaryOf(verdict), tip, ...(round > 1 ? { round } : {}) };
    ctx.say(`verify ${b.branch}: ${verdict.ok ? 'passed' : verdictText(verdict)}`);
    return verdict;
  } finally {
    frozen('checkout', '--quiet', '--detach', back.commit);
    Object.assign(ctx, back);
  }
};

/** Whether `verdict` refuses the landing: any verify that did not pass, one that timed out or never ran included.
 *  Letting those through left the gate to find what the verify would have, under the merge lock (fix 233, 2026-12-06). */
export const refusesLanding = (verdict) => Boolean(verdict && !verdict.ok);

/** `verifyGuidedBatch`, run once more in a fresh job when the first never ran (its tree's install failed, say). */
export const verifyGuidedBatchRetried = async (ctx, record, runDir, id) => {
  const first = await verifyGuidedBatch(ctx, record, runDir, id);
  if (!first?.unrun) return first;
  ctx.say('verify: no verdict came home; running it once more');
  return verifyGuidedBatch(ctx, record, runDir, id, 2);
};

/** What a refused landing says, by why its verify refused it. */
export const refusalText = (verdict, id) => (verdict.environmental
  ? `land: not started, the guided commits' verify was environmental twice (${verdict.why}), so its failures are not the branch's; \`skulkr scour drive ${id} --land\` again once the node's environment is fixed`
  : verdict.unrun || verdict.timedOut
  ? `land: not started, the guided commits' verify ${verdict.timedOut ? 'timed out' : 'never ran, twice'} (${verdict.why ?? 'see its job log'}); \`skulkr scour drive ${id} --land\` again once its cause is cleared`
  : `land: not started, the guided commits fail their verify; fix them, then \`skulkr scour drive ${id}\` and \`--land\` again`);
