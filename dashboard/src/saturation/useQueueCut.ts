import { useReorderDragList } from '@weasel-js/ui';
import { useEffect, useState } from 'react';
import { afterQueueDrag, runAboveCut } from './queueCut';
import type { OrderQueue } from './QueueRows';
import type { QueueSort } from './queueOrder';

/** Sets the areas above a queue's cut; rejects with the server's reason. */
export type RunAreas = (ids: readonly string[]) => Promise<void>;

/**
 * A queue split by a cut, as an `ItemList` draws it: `run` above it, `rest` below, `lead` the rows heading the list that
 * no cut or drag takes (its status row first). Dragging the cut sets the areas above it (`onRun`); a queued row drags
 * across it too, and one landing below bumps the rows from the cut through it (`onOrder`). A move shows at once and
 * spins the cut until the next `run` and `rest` arrive. Sorted by a column, nothing drags and no cut is drawn.
 */
export function useQueueCut({ run: runNow, rest: restNow, lead, onRun, onOrder, onPick, sort }: {
  run: readonly string[]; rest: readonly string[]; lead: readonly string[];
  onRun: RunAreas | undefined; onOrder: OrderQueue | undefined; onPick: (id: string) => void; sort: QueueSort;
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
  const set = (next: readonly string[], calls: Promise<void>[]) => {
    setMoved({ run: next, rest: queued.filter((id) => !next.includes(id)) });
    setError(null);
    Promise.all(calls).catch((e: Error) => { setMoved(null); setError(e.message); });
  };
  const drag = useReorderDragList({
    items: queued.map((id) => ({ id, label: id })),
    selectedIds: [],
    rowSelector: '[data-queued]',
    // The drag captures the pointer on the list, so a press that never drags reaches the row only through here.
    onPress: (id) => onPick(id),
    onReorder: (dragged, target) => {
      const next = afterQueueDrag(run, rest, dragged, target);
      const calls = [];
      if (onRun && next.run.join('\n') !== run.join('\n')) calls.push(onRun(next.run));
      if (onOrder && next.bump?.length) calls.push(onOrder(next.bump));
      set(next.run, calls);
    },
  });
  const movable = Boolean(onRun) && sort === null;
  const cut = rest[0];
  const listProps = movable ? {
    ref: drag.containerProps.ref,
    onNudge: (id: string, index: number, delta: -1 | 1) => { if (queued.includes(id)) drag.nudge(id, index - lead.length, delta); },
    dropIndex: drag.state.targetIndex === null ? null : drag.state.targetIndex + lead.length,
    ghost: drag.state.ghost,
    cuts: cut ? [cut] : [],
    onCutsChange: (cuts: string[]) => {
      if (!onRun || cuts[0] === undefined) return;
      const next = runAboveCut([...lead, ...queued], cuts[0], lead);
      set(next, [onRun(next)]);
    },
    cutLabel: () => 'run above',
    cutBusy: () => moved !== null,
  } : {};
  /** A queued row's drag props, with its place `i` among the queued rows. */
  const rowProps = (id: string, i: number) => (movable ? { rowProps: { ...drag.rowProps(id, i), 'data-queued': true } } : {});
  return { queued, error, listProps, rowProps, dragging: (id: string) => drag.state.draggedIds?.includes(id) };
}
