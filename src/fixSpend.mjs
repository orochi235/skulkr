import { landed } from './scourCycles.mjs';

/** What fix runs (`fixRunsIn`'s) spent on ledger `area`: their fixers' and repairs' dollars, and the defects they fixed. */
export const fixSpendOf = (runs, area) => runs.filter((r) => r.record?.area === area).flatMap((r) => r.record.batches ?? [])
  .reduce((t, b) => ({ usd: t.usd + (b.costUsd ?? 0), fixed: t.fixed + (b.verdicts ?? []).filter((v) => v.verdict === 'fixed').length }), { usd: 0, fixed: 0 });

/** Each fix run that landed for ledger `area`, as the pass it landed after: the last of `occasions` (`{ n, at }`) done
 *  by the run's finish, 0 before any. */
export const fixLandingsOf = (runs, area, occasions) => runs
  .filter((r) => r.record?.area === area && r.record.finished && landed(r.record.landing))
  .map((r) => ({ run: r.n, after: Math.max(0, ...occasions.filter((o) => o.at && o.at <= r.record.finished).map((o) => o.n)) }));
