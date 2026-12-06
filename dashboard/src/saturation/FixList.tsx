import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { useMemo } from 'react';
import { fixSidesOf } from './queueCut';
import type { OrderQueue } from './QueueRows';
import { QueueFrame, queueCells } from './QueueFrame';
import { sortedRows, type QueueSort } from './queueOrder';
import { AreaName } from './areaNames';
import { RunTag } from './RunTag';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { BumpMark, StatusMarks, fixingCellsOf } from './queueMarks';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';

/** A row's area's open defects and batches: a live row's run counts its own, so it gives the area's beside them. */
const openOf = (row: FixQueueRow | undefined) => (row?.running ? row.areaOpen : row?.open) ?? null;
const batchesOf = (row: FixQueueRow | undefined) => (row?.running ? row.areaBatches : row?.batches) ?? null;

const FIX_COLUMNS = [{ id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true }, { id: 'batches', label: 'Batches', num: true }];

/**
 * The fix queue as an `ItemList`: its live runs, then the queued areas, split by a cut the drain runs the areas above
 * (docs/scour.md "Fix queue"). Dragging the cut down runs more, up fewer; a queued row drags across it too. Sorted by a
 * column, each side of the cut is sorted on its own; the cut still drags, and no row does.
 */
export function FixList({ rows, ledgers, runs, bumped, picked, onPick, sort, onSort, onOrder, onRun }: {
  rows: readonly FixQueueRow[]; ledgers: readonly ListedLedger[]; runs: ReadonlyMap<string, number>; bumped: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
}) {
  const sides = useMemo(() => fixSidesOf(rows), [rows]);
  const lead = sides.live;
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, picked, onPick, sort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : c === 'open' ? openOf(byArea.get(id)) : batchesOf(byArea.get(id)))) });
  const ledgerOf = new Map(ledgers.map((l) => [l.id, l]));
  if (rows.length === 0) return <p className={s.empty}>Nothing to fix: add areas with <code>skulkr scour queue add</code>.</p>;
  const items: ItemListRow[] = [
    ...sides.live.map((area): ItemListRow => {
      const live = fixingCellsOf(byArea.get(area)!);
      return {
        id: area, selected: selected(area),
        label: queueCells('▸', <span className={`${s.area} ${s.sized}`}>{runs.has(area) && <RunTag run={runs.get(area)!} lead />}<span className={s.name}><AreaName id={area} /></span><span className={`${s.size} ${s.fixing}`}>{live.step}{live.defects ? ` ${live.defects}` : ''} · batch {live.batch}</span></span>, <><span className={s.num}>{openOf(byArea.get(area)) ?? '–'}</span><span className={s.num}>{batchesOf(byArea.get(area)) ?? '–'}</span></>, { title: `${area}: fixing now` }),
      };
    }),
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id);
      const i = queued.indexOf(id);
      return {
        id, selected: selected(id), dragging: dragging(id),
        label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}>{bumped.includes(id) && <BumpMark />}<span className={s.name}><AreaName id={id} /></span><StatusMarks spot={row?.spotDefect} ledger={ledgerOf.get(id)} /></span>, <><span className={s.num}>{row?.open ?? '–'}</span><span className={s.num}>{row?.batches ?? '–'}</span></>),
        ...rowProps(id, i),
      };
    }),
  ];
  return <QueueFrame label="Fix queue" columns={FIX_COLUMNS} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} />;
}
