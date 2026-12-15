/**
 * Cycled areas (docs/scour.md "Cycles"): those a fix run has landed for, so their delve and fix cycle has run once.
 * Both queues put them after the areas still on their first cycle (Mike, 2026-11-28), until repeat cycles are smoothed.
 */
import { areasOfRun } from './fixRun.mjs';

/** Whether a fix run's `landing` (`landFixBranch`'s report) says it reached `main`. */
export const landed = (landing) => typeof landing === 'string' && /^(landed with \S+: )?main (fast-forwarded|merged)/.test(landing);

/** The commit a landed fix run's `landing` says `main` took (`fast-forwarded to <sha>`, `merged the batch at <sha>`,
 *  `merged <sha> by hand`); null for a landing that names none or did not land. */
export const landedShaOf = (landing) => (landed(landing) ? /main (?:fast-forwarded to|merged(?: the batch at)?) ([0-9a-f]{7,40})\b/.exec(landing)?.[1] ?? null : null);

/** Whether `main` holds `sha`, through `git`. */
export const holds = (git, main, sha) => {
  try { git('merge-base', '--is-ancestor', sha, main); return true; } catch { return false; }
};

/**
 * Whether `main` holds the changes of the branch whose tip was `sha`: `sha` itself, or a commit with the same patch for
 * each of its commits. A landing can rewrite the branch it lands (233's, 2026-12-06, landed every fix under new ids).
 */
export const holdsChanges = (git, main, sha) => {
  if (holds(git, main, sha)) return true;
  try {
    const left = git('cherry', main, sha).split('\n').filter((l) => l.startsWith('+'));
    return left.length === 0;
  } catch { return false; }
};

/** A fix run's landing as recorded: the batch's `report`, or, when `main` does not hold the run's `branch` (the batch
 *  left it out), a line `landed` never reads as landed, so the run stays open and lands again. */
export const landingOf = (report, held, branch) => (held ? report : `left out: ${branch} is not in main; ${report}`);

/** The area ids with a landed fix run among `runs` (`fixRunsIn`'s). */
export const cycledIn = (runs) => new Set(runs.filter((r) => landed(r.record?.landing)).flatMap(areasOfRun).map((a) => a.area));
