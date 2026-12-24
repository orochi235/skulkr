import { areaSetPickOf } from './groupPick';
import type { ScourHistoryRow } from './saturation.types';

/** Whether History row `r` is on area `id`: a delve's or split's own area or ledger, or one of a fix run's areas. */
export const rowOnArea = (r: ScourHistoryRow, id: string, key: (r: ScourHistoryRow) => string | null | undefined): boolean =>
  key(r) === id || (r.kind === 'fix' && (r.areas ?? []).includes(id));

/** A fix or spot row's outcome: a fix run's tally of its defects as the server words it, `area`'s share of them where
 *  given and the run has several areas, a spot round's fixed of its defects. */
export const fixResultOf = (r: ScourHistoryRow, area?: string): string =>
  (area !== undefined ? r.byArea?.[area]?.result : undefined) ?? r.result ?? `${r.fixed ?? 0}/${r.defects ?? 0} fixed`;

/** A fix or spot row's outcome as `closed/total`: a fix run's closed of all its defects, `area`'s share where given and
 *  the run has several areas, a spot round's fixed of its defects. */
export const fixShortOf = (r: ScourHistoryRow, area?: string): string => {
  const { closed, total } = closedOf(r, area);
  return `${closed}/${total}`;
};

/** The figures `fixShortOf` words. */
export const closedOf = (r: ScourHistoryRow, area?: string): { closed: number; total: number } => {
  const t = (area !== undefined ? r.byArea?.[area]?.tally : undefined) ?? r.tally;
  if (!t) return { closed: r.fixed ?? 0, total: r.defects ?? 0 };
  return { closed: t.closed, total: t.closed + t.landing + t.fixed + t.fixing + t.question + t.open + (t.later ?? 0) };
};

/** What a fix or spot row spent, `area`'s share where given and the run has several areas; null where unknown. */
export const fixSpentOf = (r: ScourHistoryRow, area?: string): number | null => {
  const share = area !== undefined ? r.byArea?.[area] : undefined;
  return (share ? share.usd : r.usd) ?? null;
};

/** The areas a History row spans where it spans several: a fix run's or a spot fix round's; else none. */
export const rowAreasOf = (r: ScourHistoryRow): readonly string[] =>
  (r.kind === 'fix' || r.kind === 'spot') && (r.areas?.length ?? 0) > 1 ? r.areas! : [];

/** What a click on History row `r` picks: a split or carry itself (`splitPickOf`); a run over several areas picks them
 *  together, as a group the detail panel lists (`areaSetPickOf`); any other row its own area. */
export const rowPickOf = (r: ScourHistoryRow): string => {
  if (r.kind === 'split') return splitPickOf(r);
  const areas = rowAreasOf(r);
  if (areas.length) return areaSetPickOf(r.kind === 'spot' ? `spot fix round ${r.round ?? '?'}` : `fix run ${r.run ?? '?'}`, areas);
  return r.ledger ?? r.area ?? r.areas?.[0] ?? '';
};

/** What a pick naming a split or carry row starts with. */
export const SPLIT_PICK = 'split:';

/** The pick naming split or carry row `r`, which the detail panel shows (`SplitDetail`): `split:<area>@<commit>@<when>`. */
export const splitPickOf = (r: ScourHistoryRow): string => `${SPLIT_PICK}${r.area ?? r.ledger ?? ''}@${(r.commit ?? '').slice(0, 10)}@${r.ended ?? r.started ?? ''}`;

/** The split or carry row `pick` names among `rows`, or null for any other pick or one no row matches. */
export const splitRowOf = (pick: string | null, rows: readonly ScourHistoryRow[]): ScourHistoryRow | null =>
  (pick?.startsWith(SPLIT_PICK) ? rows.find((r) => r.kind === 'split' && splitPickOf(r) === pick) ?? null : null);
