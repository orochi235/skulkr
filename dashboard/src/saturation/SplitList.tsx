import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { DRAIN_ROW } from './queueCut';
import { QueueFrame, drainRowOf, queueCells } from './QueueFrame';
import { sortedRows, type QueueSort } from './queueOrder';
import type { SplitQueueRow } from './saturation.types';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';

const SPLIT_COLUMNS = [{ id: 'area', label: 'Parent' }, { id: 'open', label: 'Open', num: true }, { id: 'parts', label: 'Parts', num: true }];

/** A waiting parent's hover text: its parts, and what holds it. */
const splitTitleOf = (r: SplitQueueRow): string =>
  `${r.area} → ${r.parts.join(', ')}; ${r.open} open ${r.open === 1 ? 'defect' : 'defects'} to carry${r.held ? `; held by a ${r.held} until it ends` : ''}`;

/**
 * The split queue (docs/scour.md "Queues"): a status row for the split drain, then the delved parents whose parts have no
 * ledger yet, split by a cut the drain splits those above, each as soon as nothing holds it. A held one says what holds it.
 */
export function SplitList({ rows, picked, onPick, sort, onSort, onRun, drain }: {
  rows: readonly SplitQueueRow[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onRun: RunAreas | undefined;
  /** The live split drain's pid, null when none runs. */
  drain: number | null;
}) {
  const run = rows.filter((r) => r.run).map((r) => r.area);
  const rest = rows.filter((r) => !r.run).map((r) => r.area);
  const { queued, error, listProps, rowProps, dragging } = useQueueCut({ run, rest, lead: [DRAIN_ROW], onRun, onOrder: undefined, onPick, sort });
  if (rows.length === 0 && drain === null) return <p className={s.empty}>Nothing waits to split.</p>;
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const shown = sortedRows(queued, sort, (id, c) => (c === 'area' ? id : c === 'open' ? byArea.get(id)?.open : byArea.get(id)?.parts.length));
  const items: ItemListRow[] = [
    drainRowOf('split', drain),
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id)!;
      const i = queued.indexOf(id);
      return {
        id, selected: id === picked, dragging: dragging(id),
        label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}><span className={s.name}>{id}</span>{row.held && <span className={s.size}>held · {row.held}</span>}</span>, <><span className={s.num}>{row.open}</span><span className={s.num}>{row.parts.length}</span></>, { title: splitTitleOf(row) }),
        ...rowProps(id, i),
      };
    }),
  ];
  return <QueueFrame label="Split queue" columns={SPLIT_COLUMNS} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} onPick={onPick} />;
}
