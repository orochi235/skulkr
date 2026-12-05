/** The defect a live delve's passes have reported most often, for its hero row. */
import type { SaturationDefect, SaturationLedger } from './saturation.types';

/** The defect reported by the most of `ledger`'s passes from pass `from` on, and how many; ties go to the first
 *  found. Null before any pass from `from` reports one. */
export const mostCommonOf = (ledger: Pick<SaturationLedger, 'defects'>, from: number): { defect: SaturationDefect; seen: number } | null => {
  let best: { defect: SaturationDefect; seen: number } | null = null;
  for (const defect of ledger.defects) {
    const seen = defect.seenAt.filter((n) => n >= from).length;
    if (seen > 0 && (!best || seen > best.seen)) best = { defect, seen };
  }
  return best;
};
