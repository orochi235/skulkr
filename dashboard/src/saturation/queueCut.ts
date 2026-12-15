/**
 * A queue's cut (docs/scour.md "Fix queue" and "Delve queue cut"): a drain runs the queued areas above it, and nothing
 * takes those below. The list draws it as an `ItemList` cut, named by the first row below it, which may be the list's
 * first (`minGroup: 0`) when nothing is above it.
 */
import { movedOrder } from './queueOrder';
import type { FixQueueRow, ListedLedger } from './saturation.types';

/** Whether a live scour `running` is a delve: the one holder the delve queue leaves out (a fold, an ingest, a split or a
 *  carry holds an area without delving it, and the area keeps its place). */
export const delvingOf = (running: { does?: string | null } | null | undefined): boolean => running?.does === 'delve';

/** A fix queue's rows by side of the cut: live runs, those above it (`run`), and the rest; `cut` the first of the rest,
 *  null when every queued area is above it. */
export const fixSidesOf = (rows: readonly FixQueueRow[]) => {
  const live = rows.filter((r) => r.running).map((r) => r.area);
  const run = rows.filter((r) => !r.running && r.run).map((r) => r.area);
  const rest = rows.filter((r) => !r.running && !r.run).map((r) => r.area);
  return { live, run, rest, cut: rest[0] ?? null };
};

/** The areas above a cut moved to `cut`, in `shown` (every row as the list draws it, `lead`, the rows no cut takes,
 *  first). */
export const runAboveCut = (shown: readonly string[], cut: string | undefined, lead: readonly string[]): string[] => {
  const at = cut === undefined ? shown.length : shown.indexOf(cut);
  return shown.slice(0, at < 0 ? shown.length : at).filter((id) => !lead.includes(id));
};

/** What a drag of queued rows sets: the areas above the cut, keeping the cut in its gap unless a dragged row crosses
 *  it, and the bump of the rows below when the drag lands there. `target` indexes `[...run, cut, ...rest]` before the
 *  move, the cut a slot of its own so a drop beside it says which side it lands on; `[...run]` alone when `rest` is
 *  empty. `order` is every queued row after the move. */
export const afterQueueDrag = (run: readonly string[], rest: readonly string[], dragged: readonly string[], target: number): { run: string[]; bump: string[] | null; order: string[] } => {
  const queued = [...run, ...rest];
  const landsAbove = target <= run.length;
  const order = movedOrder(queued, dragged, landsAbove ? target : target - 1);
  const fromAbove = dragged.filter((id) => run.includes(id)).length;
  const k = run.length - fromAbove + (landsAbove ? dragged.length : 0);
  const above = order.slice(0, k);
  if (landsAbove) return { run: above, bump: null, order };
  // As `headAfterDrag`: the rows below, from the cut through the last dragged one, rank by hand from then on.
  const below = order.slice(k);
  return { run: above, bump: below.slice(0, Math.max(...dragged.map((id) => below.indexOf(id))) + 1), order };
};

/** The delve queue by side of its cut: `planned`, the areas live `scour run`s will delve, which no cut takes; those above
 *  it (`run`); and the rest. `queue` leads with the planned areas, then those above the cut, as the listing sends it. */
export const delveSidesOf = (queue: readonly string[], planned: number, cut: readonly string[]) => {
  const run = queue.slice(planned).filter((id) => cut.includes(id));
  return { planned: queue.slice(0, planned), run, rest: queue.slice(planned).filter((id) => !run.includes(id)) };
};

/** Where an area stands in a queue: its place as the queue lists number it, `now` while its run is live, `planned`
 *  while a live `scour run` has still to delve it; `above` when a drain takes it (live, planned, or above the cut). */
export type QueuePlace = { queue: 'delve' | 'fix'; place: number | 'now' | 'planned'; above: boolean };

/** Area `id`'s places in the delve queue (`queue`, its `planned` count and `cut`, `delving` while its delve is live)
 *  and the fix queue (`fixRows`), each numbered as its list numbers it; none for a queue it is not in. */
export const queuePlacesOf = (id: string, delve: { queue: readonly string[]; planned: number; cut: readonly string[]; delving: boolean }, fixRows: readonly FixQueueRow[]): QueuePlace[] => {
  const out: QueuePlace[] = [];
  const d = delveSidesOf(delve.queue, delve.planned, delve.cut);
  const delveAt = [...d.run, ...d.rest].indexOf(id);
  if (delve.delving) out.push({ queue: 'delve', place: 'now', above: true });
  else if (d.planned.includes(id)) out.push({ queue: 'delve', place: 'planned', above: true });
  else if (delveAt >= 0) out.push({ queue: 'delve', place: delveAt + 1, above: d.run.includes(id) });
  const f = fixSidesOf(fixRows);
  const fixAt = [...f.run, ...f.rest].indexOf(id);
  if (f.live.includes(id)) out.push({ queue: 'fix', place: 'now', above: true });
  else if (fixAt >= 0) out.push({ queue: 'fix', place: fixAt + 1, above: f.run.includes(id) });
  return out;
};

/** The areas with open defects the fix queue has no row for, most open first: each area's own ledger (not one a recut
 *  moved aside), and why it waits: a live delve holds it, its delve has not stopped, or nothing queued it. */
export const unqueuedOf = (rows: readonly FixQueueRow[], ledgers: readonly ListedLedger[]): { area: string; why: string }[] => {
  const listed = new Set(rows.map((r) => r.area));
  return ledgers.filter((l) => l.id === l.area && !listed.has(l.id) && l.counts.open > 0)
    .sort((a, b) => b.counts.open - a.counts.open)
    .map((l) => ({ area: l.id, why: delvingOf(l.running) ? 'delving' : l.stopped === null ? 'delve unfinished' : 'not queued' }));
};
