/**
 * A landed fix run moves its area's ledger onto the code it landed (docs/scour.md "Landing", Mike, 2026-12-06): its
 * passes review `main` from then on (`reviewAt`), and its own passes, which the stop rule's minimum counts, restart
 * there, as a spot fix's do. Without it the next delve re-read the code from before the fix and re-sighted what it fixed.
 */
import { gitIn } from './batch.mjs';
import { freezeCommitOf, ledgerOf, reviewCommitOf, writeLedger } from './ledger.mjs';
import { changedIn } from './scourSpot.mjs';

/** `carried`, the passes a receiver holding `files` at `commit` inherits, with every one of them before its code moved
 *  where those files changed since the donor's passes reviewed them: a fix run that landed in between moved them, though
 *  its move may not be on the donor's ledger yet (windease's throttle, split after fix run 14 and before its move). */
export const carriedAtOf = (root, carried, files, commit) => {
  if (!carried?.occasions?.length) return carried;
  const last = Math.max(...carried.occasions.map((o) => o.n));
  if (carried.after >= last || !changedIn(gitIn(root), carried.reviewAt ?? carried.commit, commit, files)) return carried;
  return { ...carried, after: last };
};

/** Moves area `id`'s ledger to `main`'s tip after fix run `run` landed, recording the move in `fixMoves`; answers the
 *  ledger written, or null when the area has no ledger or its code did not move. */
export const moveLedgerAfterFix = (cfg, root, id, run, say) => {
  const ledger = ledgerOf(cfg, id);
  if (!ledger?.occasions) return null;
  const git = gitIn(root);
  const from = reviewCommitOf(ledger);
  const to = freezeCommitOf(cfg, root);
  if (to === from) return null;
  const after = Math.max(0, ...ledger.occasions.map((o) => o.n));
  const changed = changedIn(git, from, to, ledger.files);
  const next = { ...ledger, reviewAt: to, fixMoves: [...(ledger.fixMoves ?? []), { run, after, from, to, changed }] };
  writeLedger(cfg, next);
  say(`ledger: ${id} moves to ${to.slice(0, 10)}${changed ? `; its next delve runs its ${cfg.saturate.minPasses} passes again` : ''}`);
  return next;
};
