import { firstPassSinceOf } from './passTime';
import type { SaturationLedger, ScourHistoryRow } from './saturation.types';
import { rowOnArea } from './historyRows';

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/**
 * The first pass of the delve live on `ledger`, from its history: a delve that paused for a spot fix and resumed is one
 * delve, so its first pass is that of the earliest delve in the chain of spot pauses (and the spot fix runs between
 * them) leading up to it. A whole fix run, a split, or a delve that stopped for any other reason ends the chain. Null
 * with no row to go by: no live delve's row, and no paused delve it resumes.
 */
export const delveStartOf = (rows: readonly ScourHistoryRow[], ledger: string): number | null => {
  const mine = rows.filter((r) => rowOnArea(r, ledger, (x) => x.ledger ?? x.area)).toSorted((a, b) => at(b).localeCompare(at(a)));
  const live = mine.findIndex((r) => r.kind === 'delve' && r.running);
  let from = live >= 0 ? (mine[live]!.from ?? null) : null;
  for (const r of mine.slice(live + 1)) {
    if (r.kind === 'fix' && r.spot) continue;
    if (r.kind !== 'delve' || !r.spotDefect || r.from === undefined) break;
    from = r.from;
  }
  return from;
};

/** The first pass of the delve live on `ledger`, by its history (`delveStartOf`), else the first pass landed since it
 *  took the area; null with no delve live. */
export const liveDelveStartOf = (ledger: SaturationLedger, rows: readonly ScourHistoryRow[]): number | null => {
  const r = ledger.running;
  if (r?.does !== 'delve') return null;
  return delveStartOf(rows, ledger.id) ?? firstPassSinceOf(ledger.passes, r.since, ledger.occasions);
};

/** How many passes the delve live on `ledger` has landed; 0 with none live. */
export const liveDelvePassesOf = (ledger: SaturationLedger, rows: readonly ScourHistoryRow[]): number => {
  const from = liveDelveStartOf(ledger, rows);
  return from === null ? 0 : Math.max(0, ledger.occasions - from + 1);
};
