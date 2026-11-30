/**
 * The Scour page queue's own order and its view sort. A drag sets the queue's order by bumping (docs/scour.md "Bumps"):
 * the queue's new order from its head through the last dragged row goes to `skulkr scour bump`, which puts those
 * areas first in that order and keeps every earlier bump after them. A column sort only changes the view.
 */

/** `shown`, the queue's ids in order, with `dragged` moved to `target` (an index into `shown` before the move, as
 *  weasel's `useReorderDragList` reports it); the dragged keep their order among themselves. */
export const movedOrder = (shown: readonly string[], dragged: readonly string[], target: number): string[] => {
  const moving = shown.filter((id) => dragged.includes(id));
  const rest = shown.filter((id) => !dragged.includes(id));
  const at = target - shown.slice(0, target).filter((id) => dragged.includes(id)).length;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
};

/** What a drag bumps: the queue's new order through the last dragged row. Every row above that ranks by hand from
 *  then on, so it stays above the dragged ones. */
export const headAfterDrag = (shown: readonly string[], dragged: readonly string[], target: number): string[] => {
  const order = movedOrder(shown, dragged, target);
  const last = Math.max(...dragged.map((id) => order.indexOf(id)));
  return order.slice(0, last + 1);
};

/** A view sort on a column, or none: the queue's own order. */
export type QueueSort = { readonly column: string; readonly dir: 'asc' | 'desc' } | null;

/** A column head's click: ascending, then descending, then the queue's own order. */
export const nextSort = (sort: QueueSort, column: string): QueueSort =>
  sort?.column !== column ? { column, dir: 'asc' } : sort.dir === 'asc' ? { column, dir: 'desc' } : null;

/** `rows` sorted by `valueOf` under `sort`, ties and rows with no value keeping queue order, no value last either way. */
export const sortedRows = <T,>(rows: readonly T[], sort: QueueSort, valueOf: (row: T, column: string) => string | number | null | undefined): T[] => {
  if (!sort) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows.map((row, i) => ({ row, i, v: valueOf(row, sort.column) })).sort((a, b) => {
    const an = a.v == null, bn = b.v == null;
    if (an || bn) return an === bn ? a.i - b.i : an ? 1 : -1;
    const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v));
    return c * sign || a.i - b.i;
  }).map((x) => x.row);
};
