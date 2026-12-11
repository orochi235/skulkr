/** The open defect a live delve's passes have reported most often, for its hero row. */
import { stateAt, statesOf } from './fixStatus';
import type { SaturationDefect, SaturationLedger } from './saturation.types';

/** The open defect (open or waiting on a question, as the hero counts it) reported by the most of `ledger`'s passes
 *  from pass `from` on, and how many; ties go to the first found. Null before any pass from `from` reports one. */
export const mostCommonOf = (ledger: Pick<SaturationLedger, 'defects' | 'states'>, from: number): { defect: SaturationDefect; seen: number } | null => {
  const states = statesOf(ledger);
  let best: { defect: SaturationDefect; seen: number } | null = null;
  for (const defect of ledger.defects) {
    const { state } = stateAt(states, defect.id);
    if (state !== 'open' && state !== 'question') continue;
    const seen = defect.seenAt.filter((n) => n >= from).length;
    if (seen > 0 && (!best || seen > best.seen)) best = { defect, seen };
  }
  return best;
};
