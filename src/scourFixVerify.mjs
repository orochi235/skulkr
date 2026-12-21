/**
 * One verify for a scour fix run of several batches (docs/scour.md "One verify a run", Mike, 2026-12-21): its batches
 * stack unverified (`ctx.verifyLater`), and once the last is fixed every commit the run made is checked together and
 * repaired as one fixer's are (`verifyAndRepair`), from the run's first base, so no batch's failure reads as the
 * tree's own. Each batch's fixer used to be verified apart, about 16 fleet verifies for every 100 defects against a
 * guided run's 5. A run of one batch is verified as before.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { areaOf } from './fixRun.mjs';
import { verifyAndRepair } from './repair.mjs';
import { guidedBaseOf, guidedPatchesOf } from './scourGuideVerify.mjs';
import { verifyOf } from './verify.mjs';

/** Whether a fix run of `batches` verifies them once at its end, rather than each after its fixer. */
export const verifiesOnce = (cfg, batches) => batches.length > 1 && Boolean(verifyOf(cfg));

/**
 * Verifies and repairs every commit area `id`'s batches of `record` made in this run, on `ctx`'s frozen tree moved to
 * the run's first base and back. `files`, the area's ledger files, join the batches' for the verify's scope.
 * `rebuild(branch, base, mbox)` makes `branch` at `base` with `mbox` applied, answering whether it applied: a repair's
 * commits go on a branch of their own, `<last batch's branch>-v`, which becomes the last batch's. Each batch with a
 * branch takes the verdict as its `verify` (`once: true`), the last its repairs and their cost. Answers the verdict's
 * summary, or null where no batch made a branch.
 */
export const verifyRunOnce = async (ctx, { record, id, runDir, files, rebuild }) => {
  const own = areaOf(record, id).batches.filter((b) => b.branch && !b.guided);
  if (!own.length) return null;
  const git = gitIn(ctx.root);
  const main = ctx.cfg.git.main;
  const last = own.at(-1);
  const tip = git('rev-parse', `${last.branch}^{commit}`);
  // From the first batch's base, so every batch's commits are the run's, not the tree's; a tip that merged `main`
  // between batches is checked as one commit of its tree on the `main` it merged (`guidedPatchesOf`).
  const on = guidedBaseOf(git, own[0].on, tip, main);
  const area = { id: `${id}~run`, files: [...new Set([...files, ...own.flatMap((b) => b.defects.flatMap((d) => d.files ?? []))])] };
  const dir = join(runDir, 'jobs', area.id, `run-${tip.slice(0, 10)}`);
  mkdirSync(dir, { recursive: true });
  const mbox = join(runDir, 'jobs', area.id, `run-${tip.slice(0, 10)}.mbox`);
  writeFileSync(mbox, `${guidedPatchesOf(git, own[0].on, tip, main)}\n`);
  const back = { commit: ctx.commit, base: ctx.base, frozenTree: ctx.frozenTree };
  const frozen = gitIn(ctx.frozen);
  frozen('checkout', '--quiet', '--detach', on);
  Object.assign(ctx, { commit: on, frozenTree: frozen('rev-parse', 'HEAD^{tree}') });
  ctx.setStage?.('verifying');
  ctx.say(`verify: the run's ${own.length} batches together, ${own.map((b) => b.branch).join(', ')}, from ${on.slice(0, 10)}`);
  let checked;
  try {
    checked = await verifyAndRepair(ctx, area, { mbox }, dir);
  } finally {
    frozen('checkout', '--quiet', '--detach', back.commit);
    Object.assign(ctx, back);
  }
  if (checked.repairs.some((r) => r.added > 0)) {
    const repaired = `${last.branch}-v`;
    if (rebuild(repaired, on, checked.mbox)) {
      try { git('branch', '-D', last.branch); } catch { /* already gone */ }
      last.branch = repaired;
    } else {
      ctx.say(`verify: the repaired commits do not apply at ${on.slice(0, 10)}; ${last.branch} kept unrepaired`);
      checked = { ...checked, ok: false, verify: { ...checked.verify, ok: false, why: 'the repaired commits did not apply' } };
    }
  }
  const verify = { ...checked.verify, once: true };
  for (const b of own) b.verify = verify;
  last.repairs = (last.repairs ?? 0) + checked.repairs.length;
  last.costUsd = (last.costUsd ?? 0) + checked.usage.reduce((sum, u) => sum + (u?.costUsd ?? 0), 0);
  return verify;
};
