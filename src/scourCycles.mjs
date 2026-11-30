/**
 * Cycled areas (docs/scour.md "Cycles"): those a fix run has landed for, so their delve and fix cycle has run once.
 * Both queues put them after the areas still on their first cycle (Mike, 2026-11-28), until repeat cycles are smoothed.
 */

/** Whether a fix run's `landing` (`landFixBranch`'s report) says it reached `main`. */
export const landed = (landing) => typeof landing === 'string' && /^(landed with \S+: )?main (fast-forwarded|merged)/.test(landing);

/** The area ids with a landed fix run among `runs` (`fixRunsIn`'s). */
export const cycledIn = (runs) => new Set(runs.filter((r) => landed(r.record?.landing)).map((r) => r.record.area));
