import { ItemList, type ItemListRow } from '@weasel-js/ui/components/ItemList';
import type { EventModifiers } from '@weasel-js/gestures';
import type { ReactNode } from 'react';
import { QueueHead, type QueueColumn } from './QueueRows';
import { toneClassOf, type StatTone } from './HeaderStats';
import type { QueueSort } from './queueOrder';
import { placeClassFor } from './queueMarks';
import { END_OF_QUEUE } from './useQueueCut';
import { priorityText } from './priority';
import s from './ScourQueue.module.css';
import f from './QueueCut.module.css';

/** A queue row's cells: its place, its priority where the queue shows one (`PriorityCell`), its area and its figures,
 *  on the queue's grid. */
export const queueCells = (place: ReactNode, area: ReactNode, figures: ReactNode, { title, priority }: { title?: string | undefined; priority?: ReactNode } = {}) => (
  <span className={`${s.cells} ${f.cells}`} title={title}>
    <span className={`${s.num} ${s.place}`}>{place}</span>{priority}{area}{figures}
  </span>
);

/** A filled five-pointed star, the priority column's head. */
const StarGlyph = () => (
  <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden><polygon points="6.00,0.40 7.47,4.38 11.71,4.55 8.38,7.17 9.53,11.25 6.00,8.90 2.47,11.25 3.62,7.17 0.29,4.55 4.53,4.38" fill="currentColor" /></svg>
);

/** The priority column's head, before the area's: a star centered over its badges, sorted 1 first. */
export const PRIORITY_COLUMN: QueueColumn = { id: 'priority', label: 'Priority', mark: <StarGlyph />, center: true };

/** A star of `n` points about the 12-unit box's center, its inner corners at `inner` of its tips' radius. */
const starPoints = (n: number, inner: number, r = 5.8, cy = 6.2): string =>
  Array.from({ length: 2 * n }, (_, i) => {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const d = i % 2 ? r * inner : r;
    return `${(6 + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
  }).join(' ');

/** Each priority's shape, filled in its ramp color: 1 a seven-pointed star, 2 a five-pointed one, 3 a circle, 4 a
 *  square, 5 a triangle pointing down. */
const PRIORITY_SHAPES: Readonly<Record<number, ReactNode>> = {
  1: <polygon points={starPoints(7, 0.38, 6, 6.3)} />,
  2: <polygon points={starPoints(5, 0.42)} />,
  3: <circle cx={6} cy={6} r={4.6} />,
  4: <rect x={1.75} y={1.75} width={8.5} height={8.5} rx={0.6} />,
  5: <polygon points="1,1.6 11,1.6 6,10.8" />,
};

/** An area's priority (1 first) in its column, a small filled shape in an item quality's color, 1 legendary to 5 poor;
 *  `–` until the tiers load or for a row of no one area. */
export function PriorityCell({ priority }: { priority: number | null }) {
  const shape = priority === null ? undefined : PRIORITY_SHAPES[priority];
  return (
    <span className={`${s.num} ${s.figure} ${s.priority}`} title={priority === null ? undefined : priorityText(priority)}>
      {shape === undefined ? '–' : (
        <svg className={`${s.priorityIcon} ${s[`p${priority}`] ?? ''}`} viewBox="0 0 12 12" role="img" aria-label={`priority ${priority}`}>{shape}</svg>
      )}
    </span>
  );
}

/** A queue row's figure: right-aligned and tabular, a size under the area's, in its column's tone. */
export function Figure({ className, tone, children }: { className?: string | undefined; tone?: StatTone | undefined; children: ReactNode }) {
  return <span className={[s.num, s.figure, tone && toneClassOf(tone), className].filter(Boolean).join(' ')}>{children}</span>;
}

/**
 * One queue split by a cut (Fix, Delve, Split): its column heads, a move's error, and its rows as an `ItemList`, with
 * the cut and drag `useQueueCut` gives (`listProps`). `queued` counts the numbered rows, which size the place column.
 */
export function QueueFrame({ label, columns, sort, onSort, error, rows, after = [], listProps, queued, className, select, tail }: {
  label: string; columns: readonly QueueColumn[]; sort: QueueSort; onSort: (sort: QueueSort) => void;
  error: string | null; rows: readonly ItemListRow[]; queued: number; className?: string;
  /** Rows drawn after the queue's end, in the same list: rows out of the queue's reach, as the delve queue's locked
   *  areas are, so a cut dragged to the end stays above them. */
  after?: readonly ItemListRow[];
  /** `useQueueCut`'s list props, and whether the list closes with the row its cut names at the bottom (`END_OF_QUEUE`). */
  listProps: { className?: string | undefined; endRow?: boolean };
  /** A row pressed with its modifiers, and a range Shift+arrow keys reach: `useQueueCut`'s `select`. */
  select: { press: (id: string, mods: EventModifiers) => void; range: (ids: string[]) => void };
  /** Rows under the queue, apart from its cut and drag, with their heading: areas it should hold and does not. */
  tail?: { label: string; rows: readonly ItemListRow[] } | undefined;
}) {
  // The list's grid sizes, on each row's label too: a dragged row's ghost copies the label outside this list.
  const grid = [s.queue, className, placeClassFor(queued)].filter(Boolean).join(' ');
  const { endRow, ...itemListProps } = listProps;
  const scoped = [
    ...rows.map((row) => ({ ...row, label: <span className={`${s.scope} ${grid}`}>{row.label}</span> })),
    ...(endRow ? [{ id: END_OF_QUEUE, muted: true, className: f.endRow, label: <span className={f.endLabel}>end of queue</span> }] : []),
    ...after.map((row) => ({ ...row, label: <span className={`${s.scope} ${grid}`}>{row.label}</span> })),
  ];
  return (
    <div className={`${s.scroll} ${grid}`}>
      <QueueHead columns={columns} sort={sort} onSort={onSort} />
      {error && <p className={s.error} role="alert">{error}</p>}
      <ItemList
        {...itemListProps}
        className={[f.list, itemListProps.className].filter(Boolean).join(' ')}
        rows={scoped}
        selectionMode="multiple"
        containerProps={{ 'aria-label': label }}
        onAction={(id, _i, mods) => { if (id !== END_OF_QUEUE) select.press(id, mods); }}
        onSelectRange={(ids) => select.range(ids.filter((id) => id !== END_OF_QUEUE))}
      />
      {tail && tail.rows.length > 0 && (
        <>
          <p className={s.tailHead}>{tail.label}</p>
          <ItemList
            className={f.list}
            rows={tail.rows.map((row) => ({ ...row, label: <span className={`${s.scope} ${grid}`}>{row.label}</span> }))}
            selectionMode="multiple"
            containerProps={{ 'aria-label': tail.label }}
            onAction={(id, _i, mods) => select.press(id, mods)}
          />
        </>
      )}
    </div>
  );
}
