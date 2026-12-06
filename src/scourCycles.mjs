/**
 * Cycled areas (docs/scour.md "Cycles"): those a fix run has landed for, so their delve and fix cycle has run once.
 * Both queues put them after the areas still on their first cycle (Mike, 2026-11-28), until repeat cycles are smoothed.
 */

/** Whether a fix run's `landing` (`landFixBranch`'s report) says it reached `main`. */
export const landed = (landing) => typeof landing === 'string' && /^(landed with \S+: )?main (fast-forwarded|merged)/.test(landing);

/** Whether `main` holds `sha`, through `git`. */
export const holds = (git, main, sha) => {
  try { git('merge-base', '--is-ancestor', sha, main); return true; } catch { return false; }
};

/** A fix run's landing as recorded: the batch's `report`, or, when `main` does not hold the run's `branch` (the batch
 *  left it out), a line `landed` never reads as landed, so the run stays open and lands again. */
export const landingOf = (report, held, branch) => (held ? report : `left out: ${branch} is not in main; ${report}`);

/** The area ids with a landed fix run among `runs` (`fixRunsIn`'s). */
export const cycledIn = (runs) => new Set(runs.filter((r) => landed(r.record?.landing)).map((r) => r.record.area));
