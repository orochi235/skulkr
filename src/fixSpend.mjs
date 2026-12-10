import { areasOfRun } from './fixRun.mjs';
import { landed } from './scourCycles.mjs';

/** The runs among `runs` (`fixRunsIn`'s) over ledger `area`. */
const runsOn = (runs, area) => runs.filter((r) => areasOfRun(r).some((a) => a.area === area));

/** What fix runs (`fixRunsIn`'s) spent on ledger `area`: their fixers' and repairs' dollars, and the defects they fixed. */
export const fixSpendOf = (runs, area) => runs.flatMap(areasOfRun).filter((a) => a.area === area).flatMap((a) => a.batches)
  .reduce((t, b) => ({ usd: t.usd + (b.costUsd ?? 0), fixed: t.fixed + (b.verdicts ?? []).filter((v) => v.verdict === 'fixed').length }), { usd: 0, fixed: 0 });

/** Each fix run that landed for ledger `area`, as the pass it landed after: the last of `occasions` (`{ n, at }`) done
 *  by the run's finish, 0 before any. */
export const fixLandingsOf = (runs, area, occasions) => runsOn(runs, area)
  .filter((r) => r.record?.finished && landed(r.record.landing))
  .map((r) => ({ run: r.n, after: Math.max(0, ...occasions.filter((o) => o.at && o.at <= r.record.finished).map((o) => o.n)) }));

/** The landed fix runs a ledger's carried defects took their status from (`fixStatusesFor`'s `carried` entries): runs on
 *  the area they were carried from, which `fixLandingsOf` leaves out, so a fix landed there reads landed here too. */
export const carriedLandingsOf = (runs, statuses) => {
  const named = new Set(Object.values(statuses ?? {}).filter((s) => s?.carried && s.run != null).map((s) => s.run));
  return runs.filter((r) => named.has(r.n) && r.record?.finished && landed(r.record.landing)).map((r) => r.n).sort((a, b) => a - b);
};
