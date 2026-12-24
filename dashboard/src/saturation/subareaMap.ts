/** The Scour page's map cut into subareas (docs/scour.md "Subareas"): each split area drawn as a frame of its parts. */
import { DEFAULT_PRIORITY, ignoredBy, priorityOf } from './priority';
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import type { ComputedIds } from './groupPick';
import type { ListedLedger, ScourSubarea } from './saturation.types';

/** The audit map's `areas` under the ids scour gives them: a whole partition area the rename table names (`svg.part3`,
 *  `svg.smil`) by its name, as its ledger, queue rows and tiers have it. `computed` is the listing's `computedIds`. A name
 *  another area has come to have as its own id does not apply (docs/scour.md "Names", Clash). */
export function withScourIds(areas: readonly AuditArea[], computed: ComputedIds): readonly AuditArea[] {
  const nameOf = new Map(Object.entries(computed).flatMap(([id, c]) => (c.slot === c.partition ? [[c.partition, id] as const] : [])));
  const own = new Set(areas.map((a) => a.id).filter((id) => !nameOf.has(id)));
  return areas.map((a) => (nameOf.has(a.id) && !own.has(nameOf.get(a.id)!) ? { ...a, id: nameOf.get(a.id)! } : a));
}

/**
 * `areas` with each area `subareas` cut drawn as its parts, each a copy of it with the part's id and file count. An
 * area whose own ledger is still the live one, none of whose parts has a ledger yet, is not split until its ledger is:
 * it stays one cell, and `shownAs` maps each of its parts to it.
 */
export function withSubareas(areas: readonly AuditArea[], subareas: readonly ScourSubarea[], ledgers: readonly ListedLedger[]): { areas: AuditArea[]; shownAs: ReadonlyMap<string, string> } {
  const live = new Set(ledgers.filter((l) => l.id === l.area).map((l) => l.area));
  const partsOf = new Map<string, ScourSubarea[]>();
  for (const p of subareas) partsOf.set(p.parent, [...(partsOf.get(p.parent) ?? []), p]);
  const shownAs = new Map<string, string>();
  const out = areas.flatMap((a) => {
    const parts = partsOf.get(a.id);
    if (!parts) return [a];
    if (live.has(a.id) && !parts.some((p) => live.has(p.id))) {
      for (const p of parts) shownAs.set(p.id, a.id);
      return [a];
    }
    return parts.map((p) => ({ ...a, id: p.id, files: p.files }));
  });
  return { areas: out, shownAs };
}

/** The area that tracks shown cell `id`: its whole parent, per `shownAs`, or itself. */
export const trackerOf = (id: string, shownAs: ReadonlyMap<string, string>): string => shownAs.get(id) ?? id;

/** The cell that shows tracked area `id` among `shown` (ids): itself, or the first of its parts `shownAs` folds into it. */
export const cellOf = (id: string, shown: readonly string[], shownAs: ReadonlyMap<string, string>): string | null =>
  shown.includes(id) ? id : shown.find((s) => shownAs.get(s) === id) ?? null;

/**
 * Each shown cell's place in `queue`, counted from 1. The parts of a whole parent share its ledger and so one place:
 * the first of them in the queue numbers the first of them among `shown`, and the rest go unnumbered.
 */
export function queuePlacesOf(queue: readonly string[], shownAs: ReadonlyMap<string, string>, shown: readonly string[] = []): Map<string, number> {
  const place = new Map<string, number>();
  const taken = new Set<string>();
  queue.forEach((id, i) => {
    const tracker = trackerOf(id, shownAs);
    if (taken.has(tracker)) return;
    taken.add(tracker);
    place.set(tracker === id ? id : cellOf(tracker, shown, shownAs) ?? id, i + 1);
  });
  return place;
}

/** `areas` with each cell's priority and tier as the scour listing resolves them (`tiers`, every scour area's that is not
 *  the default), in place of the audit map's, which knows partition areas only: a part copies its parent's otherwise. */
export const withListedTiers = (areas: readonly AuditArea[], tiers: Readonly<Record<string, string>>): AuditArea[] =>
  areas.map((a) => {
    const level = tiers[a.id];
    const { tier: _was, priority: _had, ...rest } = a;
    const priority = priorityOf(level);
    return { ...rest, ...(ignoredBy(level) ? { tier: 'off' as const } : {}), ...(priority !== DEFAULT_PRIORITY ? { priority } : {}) };
  });
