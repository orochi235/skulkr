/**
 * A landed fix run moves its area's ledger onto the code it landed (docs/scour.md "Landing", Mike, 2026-12-06): its
 * passes review `main` from then on (`reviewAt`), and its own passes, which the stop rule's minimum counts, restart
 * there, as a spot fix's do. Without it the next delve re-read the code from before the fix and re-sighted what it fixed.
 */
import { gitIn } from './batch.mjs';
import { freezeCommitOf, ledgerOf, reviewCommitOf, writeLedger } from './ledger.mjs';
import { areaFilesAt } from './scourAreas.mjs';
import { linesByFileAt } from './scourLines.mjs';
import { changedIn } from './scourSpot.mjs';
import { defectStatesOf } from './defectState.mjs';
import { runNumbered } from './fixRun.mjs';
import { holds, landedShaOf } from './scourCycles.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';

/** `carried`, the passes a receiver holding `files` at `commit` inherits, with every one of them before its code moved
 *  where those files changed since the donor's passes reviewed them: a fix run that landed in between moved them, though
 *  its move may not be on the donor's ledger yet (windease's throttle, split after fix run 14 and before its move). */
export const carriedAtOf = (root, carried, files, commit) => {
  if (!carried?.occasions?.length) return carried;
  const last = Math.max(...carried.occasions.map((o) => o.n));
  if (carried.after >= last || !changedIn(gitIn(root), carried.reviewAt ?? carried.commit, commit, files)) return carried;
  return { ...carried, after: last };
};

/** The files area `id` holds at `main`'s tip, as the partition cuts it there (`areaFilesAt`), so a ledger following
 *  `main` reviews a file the area gains and drops one it loses; `files`, the ledger's own, where `main` has no such area. */
const filesAtMainOf = (cfg, root, id, files) => {
  let now = [];
  try { now = areaFilesAt(cfg, root, id); } catch { /* no partition to read: keep the ledger's own */ }
  return now.length ? now : files;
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
  const files = filesAtMainOf(cfg, root, id, ledger.files);
  const changed = changedIn(git, from, to, [...new Set([...ledger.files, ...files])]) || files.length !== ledger.files.length || files.some((f) => !ledger.files.includes(f));
  const next = { ...ledger, files, reviewAt: to, fixMoves: [...(ledger.fixMoves ?? []), { run, after, from, to, changed }] };
  writeLedger(cfg, next);
  say(`ledger: ${id} moves to ${to.slice(0, 10)}${changed ? `; its next delve runs its ${cfg.saturate.minPasses} passes again` : ''}`);
  return next;
};

/** A fix run whose landing closed one of `ledger`'s defects (its own, or carried in from the area the run fixed) and is
 *  not in the commit its passes review; null when every such landing is. `runs` are `fixRunsIn`'s. */
export const missingFixOf = (root, ledger, runs) => {
  const git = gitIn(root);
  const at = reviewCommitOf(ledger);
  const seen = new Set();
  for (const s of defectStatesOf(ledger, runs).values()) {
    if (s.state !== 'closed' || s.reason !== 'landed' || s.run === null || seen.has(s.run)) continue;
    seen.add(s.run);
    const sha = landedShaOf(runNumbered(runs, s.run)?.record?.landing);
    if (sha && !holds(git, at, sha)) return s.run;
  }
  return null;
};

/**
 * Moves area `id`'s ledger to `main`'s tip, as a landing does (`moveLedgerAfterFix`), where it reviews code without a
 * landed fix of one of its defects: a split's part or a carry's receiver made before its donor's fix landed (windease's
 * throttle, Mike, 2026-12-14), or a landing from before landings moved ledgers. Otherwise its passes re-find what is
 * fixed, and count it toward the estimate. Answers the ledger written, or null.
 */
export const moveForMissingFix = (cfg, root, id, say, runs = fixRunsIn(cfg)) => {
  const ledger = ledgerOf(cfg, id);
  if (!ledger?.occasions) return null;
  const run = missingFixOf(root, ledger, runs);
  if (run === null) return null;
  say(`ledger: ${id} reviews ${reviewCommitOf(ledger).slice(0, 10)}, without fix run ${run}'s landing`);
  return moveLedgerAfterFix(cfg, root, id, run, say);
};

/** The share of `files`' lines at `to` that stand unchanged since `from`, by `git diff --numstat`: the lines at `from`
 *  less those deleted, over the lines at `to`; 1 where nothing changed, 0 where the files hold no lines at `to`. */
export const keptShareOf = (root, from, to, files) => {
  if (!files.length || !changedIn(gitIn(root), from, to, files)) return 1;
  const before = [...linesByFileAt(root, from, files).values()].reduce((a, b) => a + b, 0);
  let added = 0;
  let deleted = 0;
  for (const line of gitIn(root)('diff', '--numstat', from, to, '--', ...files).split('\n')) {
    const [a, d] = line.split('\t');
    if (/^\d+$/.test(a)) added += Number(a);
    if (/^\d+$/.test(d)) deleted += Number(d);
  }
  const after = before - deleted + added;
  return after > 0 ? Math.max(0, Math.min(1, (before - deleted) / after)) : 0;
};

/**
 * Moves area `id`'s ledger to `main`'s tip before a delve, wherever `main` has gone since the commit its passes review
 * (Mike, 2026-12-15: scour runs over a live code base, never a frozen one). The move is recorded in `drifts`, with
 * `kept`, the share of the area's lines its earlier passes still read (`keptShareOf`): a drift discards no pass, but
 * weighs each toward the stop rule's pass limits by what of the code it read is still there (`passesSinceMoveOf`).
 * A landed fix run's move (`moveLedgerAfterFix`) still restarts those limits. Answers the ledger written, or null where
 * it already reviews `main`'s tip.
 */
export const moveToMain = (cfg, root, id, say) => {
  const ledger = ledgerOf(cfg, id);
  if (!ledger?.occasions) return null;
  const from = reviewCommitOf(ledger);
  const to = freezeCommitOf(cfg, root);
  if (to === from) return null;
  const after = Math.max(0, ...ledger.occasions.map((o) => o.n));
  const files = filesAtMainOf(cfg, root, id, ledger.files);
  // Lines of a file the area gained count as added, of one it lost as deleted.
  const kept = keptShareOf(root, from, to, [...new Set([...ledger.files, ...files])]);
  const gained = files.filter((f) => !ledger.files.includes(f)).length;
  const lost = ledger.files.filter((f) => !files.includes(f)).length;
  const next = { ...ledger, files, reviewAt: to, drifts: [...(ledger.drifts ?? []), { after, from, to, kept: Math.round(kept * 1000) / 1000, ...(gained ? { gained } : {}), ...(lost ? { lost } : {}) }] };
  writeLedger(cfg, next);
  say(`ledger: ${id} moves to ${cfg.git.main} at ${to.slice(0, 10)}${kept < 1 ? `; ${Math.round((1 - kept) * 100)}% of its lines changed since its passes read them` : ''}${gained || lost ? `; ${gained} files joined it, ${lost} left` : ''}`);
  return next;
};
