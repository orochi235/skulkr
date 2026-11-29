/** The Scour page's map cut into subareas (docs/scour.md "Subareas"): each split area drawn as a frame of its parts. */
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import type { SaturationLedger, ScourSubarea } from './saturation.types';

/**
 * `areas` with each area `subareas` cut drawn as its parts, each a copy of it with the part's id and file count; except
 * an area whose own ledger is still the live one and none of whose parts has a ledger yet, which stays whole, its parts'
 * file counts as `parts` (drawn as seams), since that ledger is what tracks it until its first part's delve splits it. `shownAs` names, for each part folded into its
 * whole parent, the parent its queue place goes to.
 */
export function withSubareas(areas: readonly AuditArea[], subareas: readonly ScourSubarea[], ledgers: readonly SaturationLedger[]): { areas: AuditArea[]; shownAs: ReadonlyMap<string, string> } {
  const live = new Set(ledgers.filter((l) => l.id === l.area).map((l) => l.area));
  const partsOf = new Map<string, ScourSubarea[]>();
  for (const p of subareas) partsOf.set(p.parent, [...(partsOf.get(p.parent) ?? []), p]);
  const shownAs = new Map<string, string>();
  const out = areas.flatMap((a) => {
    const parts = partsOf.get(a.id);
    if (!parts) return [a];
    if (live.has(a.id) && !parts.some((p) => live.has(p.id))) {
      for (const p of parts) shownAs.set(p.id, a.id);
      return [{ ...a, parts: parts.map((p) => p.files) }];
    }
    return parts.map((p) => ({ ...a, id: p.id, files: p.files }));
  });
  return { areas: out, shownAs };
}

/** Each shown area's place in `queue`, counted from 1: a whole parent takes the first place among its parts. */
export function queuePlacesOf(queue: readonly string[], shownAs: ReadonlyMap<string, string>): Map<string, number> {
  const place = new Map<string, number>();
  queue.forEach((id, i) => {
    const shown = shownAs.get(id) ?? id;
    if (!place.has(shown)) place.set(shown, i + 1);
  });
  return place;
}
