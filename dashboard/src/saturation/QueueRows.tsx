import { nextSort, type QueueSort } from './queueOrder';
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
