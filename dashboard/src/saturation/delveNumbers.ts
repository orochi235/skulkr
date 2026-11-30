import type { ScourHistoryRow } from './saturation.types';

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/** Each delve row's number within its area, from 1 for its oldest, set-aside ledgers' delves counted with the rest. */
export const delveNumbersOf = (rows: readonly ScourHistoryRow[]): ReadonlyMap<ScourHistoryRow, number> => {
  const seen = new Map<string, number>();
  return new Map(rows.filter((r) => r.kind === 'delve').toSorted((a, b) => at(a).localeCompare(at(b))).map((r) => {
    const area = r.area ?? r.ledger ?? '';
    const n = (seen.get(area) ?? 0) + 1;
    seen.set(area, n);
    return [r, n];
  }));
};

/** The number of `area`'s live delve: its running row's, or with none yet (no pass back), one past its delves so far. */
export const liveDelveNumberOf = (rows: readonly ScourHistoryRow[], area: string): number => {
  const numbers = delveNumbersOf(rows);
  const mine = [...numbers].filter(([r]) => (r.area ?? r.ledger) === area);
  return mine.find(([r]) => r.running)?.[1] ?? mine.length + 1;
};
