import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { AreaName } from './areaNames';
import { STAT_GLYPH } from './HeaderStats';
import type { QueueColumn } from './QueueRows';
import { Figure, QueueFrame, queueCells } from './QueueFrame';
import { sortedRows, type QueueSort } from './queueOrder';
import type { SplitQueueRow } from './saturation.types';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';

const SPLIT_COLUMNS: readonly QueueColumn[] = [{ id: 'area', label: 'Parent' }, { id: 'open', label: 'Open', num: true, glyph: STAT_GLYPH.open, tone: 'found' }, { id: 'parts', label: 'Parts', num: true }];

/** A waiting parent's hover text: its parts, and what holds it. */
const splitTitleOf = (r: SplitQueueRow): string =>
  `${r.area} → ${r.parts.join(', ')}; ${r.open} open ${r.open === 1 ? 'defect' : 'defects'} to carry${r.held ? `; held by a ${r.held} until it ends` : ''}`;

/**
 * The split queue (docs/scour.md "Queues"): the delved parents whose parts have no ledger yet, split by a cut the drain
 * splits those above, each as soon as nothing holds it. A held one says what holds it.
 */
export function SplitList({ rows, picked, onPick, sort, onSort, onRun }: {
  rows: readonly SplitQueueRow[]; picked: string | null; onPick: (pick: string | null) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onRun: RunAreas | undefined;
}) {
  const run = rows.filter((r) => r.run).map((r) => r.area);
  const rest = rows.filter((r) => !r.run).map((r) => r.area);
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run, rest, lead: NO_LEAD, onRun, onOrder: undefined, picked, onPick, sort, onSort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : c === 'open' ? byArea.get(id)?.open : byArea.get(id)?.parts.length)) });
  if (rows.length === 0) return <p className={s.empty}>Nothing waits to split.</p>;
  const items: ItemListRow[] = [
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id)!;
      const i = queued.indexOf(id);
      return {
        id, selected: selected(id), dragging: dragging(id),
        label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={id} /></span>{row.held && <span className={s.size}>held · {row.held}</span>}</span>, <><Figure tone="found">{row.open}</Figure><Figure>{row.parts.length}</Figure></>, { title: splitTitleOf(row) }),
        ...rowProps(id),
      };
    }),
  ];
  return <QueueFrame label="Split queue" columns={SPLIT_COLUMNS} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} />;
}

const NO_LEAD: readonly string[] = [];
