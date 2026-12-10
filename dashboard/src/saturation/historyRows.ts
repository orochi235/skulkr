import type { DefectTally, ScourHistoryRow } from './saturation.types';

/** Whether History row `r` is on area `id`: a delve's or split's own area or ledger, or one of a fix run's areas. */
export const rowOnArea = (r: ScourHistoryRow, id: string, key: (r: ScourHistoryRow) => string | null | undefined): boolean =>
  key(r) === id || (r.kind === 'fix' && (r.areas ?? []).includes(id));

/** The order a tally reads in: what needs nothing more first, what waits on someone last. */
const ORDER = ['closed', 'landing', 'fixed', 'fixing', 'question', 'open'] as const;

/** A tally's non-zero states as text, `5 closed, 8 fixed`, as `scour drive ls` prints it. */
export const tallyTextOf = (t: DefectTally): string => ORDER.filter((k) => t[k]).map((k) => `${t[k]} ${k}`).join(', ') || 'none';

/** A fix or spot row's outcome: a fix run's tally of its defects, a spot round's fixed of its defects. */
export const fixResultOf = (r: ScourHistoryRow): string =>
  r.tally ? `${tallyTextOf(r.tally)} of ${r.defects ?? 0}` : `${r.fixed ?? 0}/${r.defects ?? 0} fixed`;
