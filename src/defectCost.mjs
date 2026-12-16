/**
 * What finding and fixing defects cost, kept apart: detection is a ledger's delve passes, fixing its fix runs' batches
 * (fixers and repairs; a guided group's one session already split among its areas, `groupSharesOf`).
 */
import { areasOfRun } from './fixRun.mjs';

/** The verdicts by which a fix run's own batch closes a defect: a fix (once it lands) or the fixer's dismissal. */
export const CLOSING_VERDICTS = new Set(['fixed', 'not a defect', 'duplicate']);
const DISMISSED = new Set(['dismissed', 'duplicate']);

/** What `ledger`'s delve passes cost, in dollars: the list serves it as the ledger's `costUsd`. */
export const detectUsdOf = (ledger) => ledger.occasions.reduce((sum, o) => sum + (o.costUsd ?? 0), 0);

/** What fix run `run` (`fixRunsIn`'s) cost, in dollars, and each of its areas' part of that: null for an area none of
 *  whose batches has a known cost (a guided batch whose session was never found), and for the run where no area's is
 *  known, so a reader shows it as unknown rather than free. */
export const runCostOf = (run) => {
  const byArea = {};
  for (const a of areasOfRun(run)) {
    const known = (a.batches ?? []).map((b) => b.costUsd).filter((c) => c != null);
    const prior = byArea[a.area] ?? null;
    byArea[a.area] = known.length ? (prior ?? 0) + known.reduce((sum, c) => sum + c, 0) : prior;
  }
  const known = Object.values(byArea).filter((u) => u != null);
  return { usd: known.length ? known.reduce((sum, u) => sum + u, 0) : null, byArea };
};

/**
 * What fixing `ledger`'s defects cost: `fixUsd`, the part of every run in `runs` on the area its directory names (`id`,
 * else its area), `costs` being `runs.map(runCostOf)`; `perFound`, its passes' cost (`detectUsdOf`) over the defects
 * found; `perClosed`, `fixUsd` over the defects one of those runs closed, by its landing or by its own batch's
 * dismissal (its served `states`; not an unlanded fix, nor a closing by a ruling, the registry, a move or a carry).
 * Each per-defect figure is null over none.
 * @returns {{ fixUsd: number, perFound: number | null, perClosed: number | null }}
 */
export const costOf = (ledger, runs, costs = runs.map(runCostOf)) => {
  const id = ledger.id ?? ledger.area;
  const own = new Map();
  let fixUsd = 0;
  runs.forEach((r, i) => {
    if (!Object.hasOwn(costs[i].byArea, id)) return;
    fixUsd += costs[i].byArea[id] ?? 0;
    own.set(r.n, areasOfRun(r).filter((a) => a.area === id).flatMap((a) => a.batches ?? []).flatMap((b) => b.verdicts ?? []));
  });
  const dismissedBy = (n, defect) => (own.get(n) ?? []).some((v) => v.id === defect && v.verdict !== 'fixed' && CLOSING_VERDICTS.has(v.verdict));
  const closed = Object.entries(ledger.states ?? {}).filter(([defect, s]) => s.state === 'closed' && own.has(s.run)
    && (s.reason === 'landed' || (DISMISSED.has(s.reason) && dismissedBy(s.run, defect)))).length;
  const found = ledger.defects.length;
  return { fixUsd, perFound: found ? detectUsdOf(ledger) / found : null, perClosed: closed ? fixUsd / closed : null };
};
