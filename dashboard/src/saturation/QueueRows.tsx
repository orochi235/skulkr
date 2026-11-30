import { useReorderDragList } from '@weasel-js/ui';
import { useEffect, useState, type KeyboardEvent, type PointerEvent, type RefCallback } from 'react';
import { headAfterDrag, nextSort, type QueueSort } from './queueOrder';
import s from './ScourQueue.module.css';

/** Sets a queue's order from its head: `head` goes first, in that order (`skulkr scour bump`); rejects with the
 *  server's reason. */
export type OrderQueue = (head: readonly string[]) => Promise<void>;

/** A queue's column heads, every one but the place column a sort button cycling ascending, descending and the
 *  queue's own order, the sorted one marked with its direction. */
export function QueueHead({ columns, sort, onSort }: {
  columns: readonly { id: string; label: string; num?: boolean }[]; sort: QueueSort; onSort: (sort: QueueSort) => void;
}) {
  return (
    <div className={`${s.cells} ${s.columns}`}>
      <span />
      {columns.map((c) => {
        const dir = sort?.column === c.id ? sort.dir : null;
        return (
          <button key={c.id} type="button" className={`${s.sort}${c.num ? ` ${s.num}` : ''}${dir ? ` ${s.sorted}` : ''}`}
            aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
            title={dir === 'desc' ? 'Back to queue order' : `Sort by ${c.label.toLowerCase()}`} onClick={() => onSort(nextSort(sort, c.id))}>
            {c.label}{dir === 'asc' ? ' ↑' : dir === 'desc' ? ' ↓' : ''}
          </button>
        );
      })}
    </div>
  );
}

/** What a queued row takes to drag: its `<li>`'s attributes and its button's handlers. */
export interface QueueRowDrag {
  li: { 'data-queued': true; className: string };
  button: { onPointerDown?: (e: PointerEvent) => void; onKeyDown?: (e: KeyboardEvent) => void };
}

/**
 * A queue's queued rows in the order to show, and what each takes to drag: `ids` in queue order, the order a drag just
 * set shown until the next `ids` arrive. Rows drag only with `onOrder` and no view sort; a press that never drags
 * picks the row (`onPick`), and Alt+↑/↓ on a focused row moves it one place.
 */
export function useQueueDrag(ids: readonly string[], sorted: boolean, onOrder: OrderQueue | undefined, onPick: (id: string) => void) {
  const [moved, setMoved] = useState<readonly string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setMoved(null), [ids]);
  const order = moved ?? ids;
  const drag = useReorderDragList({
    items: order.map((id) => ({ id, label: id })),
    selectedIds: [],
    rowSelector: '[data-queued]',
    // The drag captures the pointer on the list, so a press that never drags reaches the row only through here.
    onPress: (id) => onPick(id),
    onReorder: (dragged, target) => {
      if (!onOrder) return;
      const head = headAfterDrag(order, dragged, target);
      setMoved([...head, ...order.filter((id) => !head.includes(id))]);
      setError(null);
      onOrder(head).catch((e: Error) => { setMoved(null); setError(e.message); });
    },
  });
  const on = Boolean(onOrder) && !sorted;
  const rowFor = (id: string, i: number, className: string): QueueRowDrag => {
    const t = drag.state.targetIndex;
    const cls = [className, drag.state.draggedIds?.includes(id) && s.dragging, t === i && s.dropBefore, t === order.length && i === order.length - 1 && s.dropAfter]
      .filter(Boolean).join(' ');
    return {
      li: { 'data-queued': true, className: cls },
      button: on ? {
        onPointerDown: drag.rowProps(id, i).onPointerDown,
        onKeyDown: (e) => {
          if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
          e.preventDefault();
          drag.nudge(id, i, e.key === 'ArrowUp' ? -1 : 1);
        },
      } : {},
    };
  };
  return { order, rowFor, error, listRef: (on ? drag.containerProps.ref : undefined) as RefCallback<HTMLOListElement> | undefined };
}
