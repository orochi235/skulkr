import { useReorderDragList } from '@weasel-js/ui';
import { useLatest } from '@weasel-js/react';
import { useEffect, useState } from 'react';
import { afterQueueDrag, runAboveCut } from './queueCut';
import f from './QueueCut.module.css';
import type { OrderQueue } from './QueueRows';
import type { QueueSort } from './queueOrder';
import { useQueueSelection } from './useQueueSelection';

/** The id of the row closing a queue, under its last area, that the cut names when every area is above it: ItemList
 *  names a cut by the row below it, so with no such row a cut could not sit at the bottom, nor be drawn there. Not `'\0end'`, which is
 *  weasel's `LIST_END`, a cut below every row, this one too. */
export const END_OF_QUEUE = '\u0000end-of-queue';

/** The cut's slot among the rows a drag measures. */
const CUT_SLOT = '\u0000cut';

/** Sets the areas above a queue's cut; rejects with the server's reason. */
export type RunAreas = (ids: readonly string[]) => Promise<void>;

/**
 * A queue split by a cut, as an `ItemList` draws it: `run` above it, `rest` below, `lead` the rows heading the list that
 * no cut or drag takes (its status row first). Dragging the cut sets the areas above it (`onRun`); a queued row drags
 * across it too, and one landing below bumps the rows from the cut through it (`onOrder`). A move shows at once and
 * spins the cut until the next `run` and `rest` arrive. Rows select several at once (`useQueueSelection`), and a drag
 * moves every selected row. A double click on a row below the cut moves it to the head of the rows below. Sorted by a column (`view`), each side
 * is sorted on its own, so the cut stays and drags; a drop there sets the order as drawn, from the head through the
 * dropped rows (and every row above the cut), and turns the sort off (`onSort`) so the move shows. `shown` is the queued
 * rows as the list draws them.
 */
export function useQueueCut({ run: runNow, rest: restNow, lead, onRun, onOrder, picked, onPick, sort, onSort, view }: {
  run: readonly string[]; rest: readonly string[]; lead: readonly string[];
  onRun: RunAreas | undefined; onOrder: OrderQueue | undefined; picked: string | null; onPick: (pick: string | null) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void;
  view: (ids: readonly string[]) => string[];
}) {
  // A move just made, shown until the next rows arrive.
  const [moved, setMoved] = useState<{ run: readonly string[]; rest: readonly string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Each poll brings new rows; only a changed split, the move reaching the server's listing, retires it.
  const split = `${runNow.join('\n')}\n|\n${restNow.join('\n')}`;
  useEffect(() => setMoved(null), [split]);
  const run = moved?.run ?? runNow;
  const rest = moved?.rest ?? restNow;
  const queued = [...run, ...rest];
  const movable = Boolean(onRun);
  const shown = { run: view(run), rest: view(rest) };
  const set = (next: readonly string[], calls: Promise<void>[], order: readonly string[] = queued) => {
    setMoved({ run: next, rest: order.filter((id) => !next.includes(id)) });
    setError(null);
    Promise.all(calls).catch((e: Error) => { setMoved(null); setError(e.message); });
  };
  const cut = shown.rest[0];
  const selection = useQueueSelection({ picked, order: [...lead, ...shown.run, ...shown.rest], onPick });
  /** A drop at `target` among `from`'s rows, the queue's own order or as drawn. */
  const reorder = (dragged: readonly string[], target: number, from: { run: readonly string[]; rest: readonly string[] } = { run, rest }) => {
    const next = afterQueueDrag(from.run, from.rest, dragged, target);
    const calls = [];
    if (onRun && next.run.join('\n') !== run.join('\n')) calls.push(onRun(next.run));
    // Only the dragged rows are bumped by hand; those above them in the head are carried, to keep their places.
    if (onOrder && next.bump?.length) calls.push(onOrder(next.bump, next.bump.filter((id) => !dragged.includes(id))));
    set(next.run, calls, next.order);
  };
  /** A row below the cut moved to the head of the rows below it, as a drop just under the cut would. */
  const toHead = (id: string) => {
    if (!movable || !rest.includes(id) || shown.rest[0] === id) return;
    reorderShown([id], run.length + 1);
  };
  // The drag's pointer capture sends a double click to the list, not the row, so the row is found by where it was.
  const toHeadRef = useLatest(toHead);
  useEffect(() => {
    const onDoubleClick = (e: MouseEvent) => {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-queued][data-area]');
      if (row?.dataset.area) toHeadRef.current(row.dataset.area);
    };
    document.addEventListener('dblclick', onDoubleClick);
    return () => document.removeEventListener('dblclick', onDoubleClick);
  }, [toHeadRef]);
  // The cut bar is a slot of the drag's own, so a drop beside it lands on the side of it the pointer is on; without
  // it, the row just below the cut dropped just above it would be a drop in place.
  const slotOf = (i: number) => (cut !== undefined && i >= run.length ? i + 1 : i);
  const reorderShown = (dragged: readonly string[], target: number) => {
    reorder(dragged, target, shown);
    if (sort !== null) onSort(null);
  };
  const drag = useReorderDragList({
    items: [...shown.run, ...(cut === undefined ? [] : [CUT_SLOT]), ...shown.rest].map((id) => ({ id, label: id })),
    // Dragging a selected row drags every selected queued row with it.
    selectedIds: selection.ids.filter((id) => queued.includes(id)),
    rowSelector: "[data-queued], [role='separator']",
    // The drag captures the pointer on the list, so a press that never drags reaches the row only through here.
    onPress: (id, mods) => selection.press(id, mods),
    onReorder: (dragged, target) => reorderShown(dragged, target),
  });
  const target = drag.state.targetIndex;
  const atCut = cut !== undefined && target === run.length;
  const cutProps = onRun ? {
    cuts: cut ? [cut] : queued.length > 0 ? [END_OF_QUEUE] : [],
    // The cut may sit above the first row, when nothing is above it.
    minGroup: 0,
    onCutsChange: (cuts: string[]) => {
      if (!onRun || cuts[0] === undefined) return;
      const above = runAboveCut([...lead, ...shown.run, ...shown.rest], cuts[0], lead);
      // Kept in queue order, so a sorted view's move shows in the queue's own order once the sort is off.
      const next = queued.filter((id) => above.includes(id));
      set(next, [onRun(next)]);
    },
    cutLabel: () => 'drag to set active items',
    cutBusy: () => moved !== null,
  } : {};
  const listProps = !movable ? { ...cutProps, className: undefined } : {
    ...cutProps,
    ref: drag.containerProps.ref,
    onNudge: (id: string, index: number, delta: -1 | 1) => { if (queued.includes(id)) drag.nudge(id, slotOf(index - lead.length), delta); },
    // A drop above the cut marks the bar; one below it, the row under it.
    dropIndex: target === null || atCut ? null : lead.length + (cut !== undefined && target > run.length ? target - 1 : target),
    className: atCut ? f.dropAboveCut : undefined,
    ghost: drag.state.ghost,
  };
  const drawn = [...shown.run, ...shown.rest];
  /** A queued row's drag props, at its place among the rows as drawn (the queue's order unless sorted). */
  const rowProps = (id: string) => (movable ? { rowProps: { ...drag.rowProps(id, slotOf(drawn.indexOf(id))), 'data-queued': true, 'data-area': id } } : {});
  return {
    queued, shown: drawn, error, listProps: { ...listProps, endRow: Boolean(onRun) && queued.length > 0 }, rowProps, dragging: (id: string) => drag.state.draggedIds?.includes(id),
    selected: selection.isSelected, select: { press: selection.press, range: selection.range },
  };
}
