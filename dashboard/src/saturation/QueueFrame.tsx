import { ItemList, type ItemListRow } from '@weasel-js/ui/components/ItemList';
import type { ReactNode } from 'react';
import { DRAIN_ROW } from './queueCut';
import { QueueHead } from './QueueRows';
import type { QueueSort } from './queueOrder';
import { placeClassFor } from './queueMarks';
import s from './ScourQueue.module.css';
import f from './QueueCut.module.css';

/** A queue row's cells: its place, its area and its figures, on the queue's grid; `live` lets its status take its own
 *  width after the area. */
export const queueCells = (place: ReactNode, area: ReactNode, figures: ReactNode, { title, live = false }: { title?: string | undefined; live?: boolean } = {}) => (
  <span className={`${s.cells} ${f.cells}${live ? ` ${s.live}` : ''}`} title={title}>
    <span className={`${s.num} ${s.place}`}>{place}</span>{area}{figures}
  </span>
);

/** The status row heading a queue: its drain, idle or running with its pid. */
export const drainRowOf = (name: string, drain: number | null): ItemListRow => ({
  id: DRAIN_ROW, muted: drain === null,
  label: queueCells('', <span className={s.area}>{name} drain</span>, <span className={`${s.num} ${drain === null ? s.place : s.fixing}`}>{drain === null ? 'idle' : `running · pid ${drain}`}</span>, { live: true }),
});

/**
 * One queue split by a cut (Fix, Delve, Split): its column heads, a move's error, and its rows as an `ItemList`, the
 * status row first, with the cut and drag `useQueueCut` gives (`listProps`). `queued` counts the numbered rows, which
 * size the place column.
 */
export function QueueFrame({ label, columns, sort, onSort, error, rows, listProps, queued, className, onPick }: {
  label: string; columns: readonly { id: string; label: string; num?: boolean }[]; sort: QueueSort; onSort: (sort: QueueSort) => void;
  error: string | null; rows: readonly ItemListRow[]; listProps: { className?: string | undefined }; queued: number; className?: string; onPick: (id: string) => void;
}) {
  // The list's grid sizes, on each row's label too: a dragged row's ghost copies the label outside this list.
  const grid = [className, placeClassFor(queued)].filter(Boolean).join(' ');
  const scoped = rows.map((row) => ({ ...row, label: <span className={`${s.scope} ${grid}`}>{row.label}</span> }));
  return (
    <div className={`${s.scroll} ${grid}`}>
      <QueueHead columns={columns} sort={sort} onSort={onSort} />
      {error && <p className={s.error} role="alert">{error}</p>}
      <ItemList
        {...listProps}
        className={[f.list, listProps.className].filter(Boolean).join(' ')}
        rows={scoped}
        selectionMode="single"
        containerProps={{ 'aria-label': label }}
        onAction={(id) => id !== DRAIN_ROW && onPick(id)}
      />
    </div>
  );
}
