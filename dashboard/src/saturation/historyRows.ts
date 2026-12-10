import type { ScourHistoryRow } from './saturation.types';

/** Whether History row `r` is on area `id`: a delve's or split's own area or ledger, or one of a fix run's areas. */
export const rowOnArea = (r: ScourHistoryRow, id: string, key: (r: ScourHistoryRow) => string | null | undefined): boolean =>
  key(r) === id || (r.kind === 'fix' && (r.areas ?? []).includes(id));

/** A fix or spot row's outcome: a fix run's tally of its defects as the server words it, a spot round's fixed of its
 *  defects. */
export const fixResultOf = (r: ScourHistoryRow): string => r.result ?? `${r.fixed ?? 0}/${r.defects ?? 0} fixed`;
