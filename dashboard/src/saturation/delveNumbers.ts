import type { ScourHistoryRow } from './saturation.types';

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/** Each delve row's number across every area, from 1 for the oldest delve scour has run, as a fix run's number is. */
export const delveNumbersOf = (rows: readonly ScourHistoryRow[]): ReadonlyMap<ScourHistoryRow, number> =>
  new Map(rows.filter((r) => r.kind === 'delve').toSorted((a, b) => at(a).localeCompare(at(b))).map((r, i) => [r, i + 1]));

/** Each live delve's number by its area: its running row's, or with none yet (no pass back), the next past every delve
 *  so far, live delves without a row taking them in the order they started. */
export const liveDelveNumbersFor = (
  rows: readonly ScourHistoryRow[], live: readonly { readonly area: string; readonly since: string }[],
): ReadonlyMap<string, number> => {
  const numbers = delveNumbersOf(rows);
  const byArea = new Map([...numbers].filter(([r]) => r.running).map(([r, n]) => [r.area ?? r.ledger, n]));
  const out = new Map<string, number>();
  let next = numbers.size;
  for (const d of live.toSorted((a, b) => a.since.localeCompare(b.since) || a.area.localeCompare(b.area)))
    out.set(d.area, byArea.get(d.area) ?? ++next);
  return out;
};
