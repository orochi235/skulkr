/** Holding an area's ledger and a frozen worktree of its commit while a delve, ingest or fold works on it. */
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { loggingSay } from './delveLive.mjs';
import { freezeCommitOf, requireSameCommit, reviewCommitOf, withLedgerHeld } from './ledger.mjs';
import { ledgerLinesOf } from './scourLines.mjs';
import { moveForMissingFix, moveToMain } from './scourMove.mjs';
import { startScourLedger } from './scourSplit.mjs';
import { onStopSignal, pruneJobs } from './scourTeardown.mjs';

/** `n` as two digits, as occasion keys number them. */
export const pad = (n) => String(n).padStart(2, '0');

/**
 * The area's ledger and a frozen worktree of its commit, held by this process alone, then `work` run with them; the
 * worktree and the hold are let go however it ends, a stop signal included (`scourTeardown.mjs`). An existing ledger's delve
 * moves it to `main`'s tip first (`moveToMain`); a fold resumes at the commit it reviews. `at` naming another commit
 * than the ledger's is refused unless `acceptOther`; with `fresh`, the ledger is moved aside to `<area>.<commit>`.
 * A new ledger freezes at `at`, else `main`'s tip. `about` goes on the hold's lease, and `work`'s `say` also writes the
 * ledger's `scour.log`.
 */
export const withFrozen = async (cfg, root, id, { fresh, at, acceptOther, about, say }, work) => withLedgerHeld(cfg, id, { fresh, about }, async (held) => {
  const logged = loggingSay(cfg, id, say);
  const git = gitIn(root);
  const wanted = at === undefined ? undefined : freezeCommitOf(cfg, root, at);
  if (!acceptOther) requireSameCommit(held, at, wanted);
  let ledger = held;
  if (!ledger) {
    const commit = wanted ?? freezeCommitOf(cfg, root);
    ledger = await startScourLedger(cfg, root, id, commit, `${id}'s first ${about?.does ?? 'pass'}`);
  }
  // A ledger reviewing code a landed fix of its own defects is missing from moves to `main` first (`moveForMissingFix`),
  // restarting its pass limits as the landing would have; any other drift of `main` since its passes moves it too
  // (`moveToMain`), so a delve always reviews `main`'s tip.
  if (held && wanted === undefined) {
    ledger = moveForMissingFix(cfg, root, id, logged) ?? ledger;
    if (about?.does === 'delve') ledger = moveToMain(cfg, root, id, logged) ?? ledger;
  }
  if (ledger.lines === undefined) ledger = { ...ledger, lines: ledgerLinesOf(cfg, root, ledger, id) };
  const commit = reviewCommitOf(ledger);
  pruneJobs(cfg, id);
  const frozen = addWorktree(root, `${cfg.naming.prefix}-saturate-${id}`, commit);
  const offSignal = onStopSignal(() => {
    removeWorktree(root, frozen);
    pruneJobs(cfg, id);
  });
  try {
    let base = commit;
    try {
      base = git('merge-base', commit, `${cfg.git.remote}/${cfg.git.main}`);
    } catch { /* no remote: the commit is its own base */ }
    return await work({ ledger, frozen, base, commit, wanted, say: logged });
  } finally {
    offSignal();
    removeWorktree(root, frozen);
    pruneJobs(cfg, id);
  }
});
