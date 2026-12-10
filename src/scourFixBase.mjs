/**
 * Where a scour fix run's batches start (docs/scour.md "Stacking"). An area's fixes stack: each batch is fixed on the
 * tip of the one before it, and a run given no `--on` starts from the area's newest fix branch, so that branch always
 * holds all of the area's unlanded fixes.
 */
import { gitIn } from './batch.mjs';
import { areasOfRun } from './fixRun.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';

/** Each batch branch the fix runs' records name for `area`, newest first (highest run, then batch), with whether it is
 *  `ok`: its verify did not fail, or failed at a tip the branch has since moved past (`tipOf` answers a branch's tip,
 *  null when it is gone), or it is run `reverify`'s, whose landing verifies it again. A dropped run's (`scour halt` on a
 *  guided run) left out, its defects being open again. */
export const fixBranchesOf = (area, runs, tipOf = () => null, reverify = null) => runs
  .filter((r) => !r.record?.dropped)
  .flatMap((r) => areasOfRun(r).filter((a) => a.area === area).flatMap((a) => a.batches).filter((b) => b.branch).map((b) => {
    const now = b.verify?.ok === false && b.verify.tip ? tipOf(b.branch) : null;
    return { run: r.n, n: b.n, branch: b.branch, ok: r.n === reverify || b.verify?.ok !== false || Boolean(b.verify.unrun) || (now !== null && now !== b.verify.tip) };
  }))
  .sort((a, b) => b.run - a.run || b.n - a.n);

/** A branch's tip in `git`'s repository, or null when there is no such branch. */
export const branchTipIn = (git) => (branch) => {
  try {
    return git('rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`);
  } catch {
    return null;
  }
};

/**
 * The branch a run on `area` with no `--on` stacks on: the newest whose verify did not fail at its current tip (a
 * guided branch fixed after a failed verify counts again), while it still exists in `root` and `main` does not already
 * hold it. Null otherwise, and the run starts from `main`'s tip. `reverify` names a guided run being landed: its verify
 * runs again before the lock, so its branch counts even where the last verify at that tip failed (a flaky test).
 */
export const stackBranchFor = (cfg, root, area, runs = fixRunsIn(cfg), { reverify = null } = {}) => {
  const git = gitIn(root);
  const tipOf = branchTipIn(git);
  const newest = fixBranchesOf(area, runs, tipOf, reverify).find((b) => b.ok);
  if (!newest || !tipOf(newest.branch)) return null;
  try {
    git('merge-base', '--is-ancestor', newest.branch, cfg.git.main);
    return null;
  } catch {
    return newest.branch;
  }
};
