/**
 * What finding and fixing defects cost, kept apart: detection is a ledger's delve passes, fixing its fix runs' batches
 * (fixers and repairs; a guided group's one session already split among its areas, `groupSharesOf`).
 */
import { areasOfRun } from './fixRun.mjs';

/** What `ledger`'s delve passes cost, in dollars. */
export const detectUsdOf = (ledger) => ledger.occasions.reduce((sum, o) => sum + (o.costUsd ?? 0), 0);

/** What fix run `run` (`fixRunsIn`'s) cost, in dollars, and each of its areas' part of that. */
export const runCostOf = (run) => {
  const byArea = {};
  for (const a of areasOfRun(run)) byArea[a.area] = (byArea[a.area] ?? 0) + (a.batches ?? []).reduce((sum, b) => sum + (b.costUsd ?? 0), 0);
  return { usd: Object.values(byArea).reduce((sum, u) => sum + u, 0), byArea };
};

/**
 * What finding and fixing `ledger`'s defects cost: `detectUsd`, its passes; `fixUsd`, the part of every run in `runs`
 * on the area its directory names (`id`, else its area); `perFound`, detection over the defects found; `perClosed`,
 * fixing over the defects a run closed (its served `states`: `closed` naming a `run`, so not an unlanded fix, nor a
 * closing no run touched). Each per-defect figure is null over none.
 * @returns {{ detectUsd: number, fixUsd: number, perFound: number | null, perClosed: number | null }}
 */
export const costOf = (ledger, runs) => {
  const detectUsd = detectUsdOf(ledger);
  const id = ledger.id ?? ledger.area;
  const fixUsd = runs.reduce((sum, r) => sum + (runCostOf(r).byArea[id] ?? 0), 0);
  const found = ledger.defects.length;
  const closed = Object.values(ledger.states ?? {}).filter((s) => s.state === 'closed' && s.run != null).length;
  return { detectUsd, fixUsd, perFound: found ? detectUsd / found : null, perClosed: closed ? fixUsd / closed : null };
};
