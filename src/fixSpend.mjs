/** What fix runs (`fixRunsIn`'s) spent on ledger `area`: their fixers' and repairs' dollars, and the defects they fixed. */
export const fixSpendOf = (runs, area) => runs.filter((r) => r.record?.area === area).flatMap((r) => r.record.batches ?? [])
  .reduce((t, b) => ({ usd: t.usd + (b.costUsd ?? 0), fixed: t.fixed + (b.verdicts ?? []).filter((v) => v.verdict === 'fixed').length }), { usd: 0, fixed: 0 });
