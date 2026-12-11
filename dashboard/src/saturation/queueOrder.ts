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

/** A stored sort (`JSON.stringify`'s), when it is one; none where it is not. */
export const readQueueSort = (stored: string): QueueSort | undefined => {
  try {
    const v = JSON.parse(stored) as unknown;
    if (v === null) return null;
    const o = v as { column?: unknown; dir?: unknown };
    return typeof o.column === 'string' && (o.dir === 'asc' || o.dir === 'desc') ? { column: o.column, dir: o.dir } : undefined;
  } catch { return undefined; }
};

/** The direction a column's first click sorts: a numeric column largest first, any other ascending (Mike, 2026-12-08).
 *  The place column is the queue's own order, which no click sorts. */
export const firstDirOf = (numeric: boolean): 'asc' | 'desc' => (numeric ? 'desc' : 'asc');

/** A column head's click: its first direction (`firstDirOf`), then the other, then the queue's own order. */
export const nextSort = (sort: QueueSort, column: string, numeric = false): QueueSort => {
  const first = firstDirOf(numeric);
  if (sort?.column !== column) return { column, dir: first };
  return sort.dir === first ? { column, dir: first === 'asc' ? 'desc' : 'asc' } : null;
};

/** `rows` sorted by `valueOf` under `sort`, ties keeping queue order. A row with no value, shown as a dash, sorts as -1
 *  (Mike, 2026-12-05). */
export const sortedRows = <T,>(rows: readonly T[], sort: QueueSort, valueOf: (row: T, column: string) => string | number | null | undefined): T[] => {
  if (!sort) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows.map((row, i) => ({ row, i, v: valueOf(row, sort.column) ?? -1 })).sort((a, b) => {
    const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v));
    return c * sign || a.i - b.i;
  }).map((x) => x.row);
};
