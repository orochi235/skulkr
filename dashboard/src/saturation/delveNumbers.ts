import type { ScourHistoryRow } from './saturation.types';

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/** Each delve row's number across every area, from 1 for the oldest delve scour has run, as a fix run's number is. */
export const delveNumbersOf = (rows: readonly ScourHistoryRow[]): ReadonlyMap<ScourHistoryRow, number> =>
  new Map(rows.filter((r) => r.kind === 'delve').toSorted((a, b) => at(a).localeCompare(at(b))).map((r, i) => [r, i + 1]));

/** The number of `area`'s live delve: its running row's, or with none yet (no pass back), one past every delve so far. */
export const liveDelveNumberOf = (rows: readonly ScourHistoryRow[], area: string): number => {
  const numbers = delveNumbersOf(rows);
  return [...numbers].find(([r]) => r.running && (r.area ?? r.ledger) === area)?.[1] ?? numbers.size + 1;
};
