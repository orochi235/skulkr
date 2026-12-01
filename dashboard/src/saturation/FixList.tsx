import { ItemList, type ItemListRow } from '@weasel-js/ui/components/ItemList';
import { useMemo, type ReactNode } from 'react';
import { DRAIN_ROW, fixSidesOf } from './queueCut';
import { QueueHead, type OrderQueue } from './QueueRows';
import { sortedRows, type QueueSort } from './queueOrder';
import { RunTag } from './RunTag';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { BumpMark, StatusMarks, fixingText, placeClassFor } from './queueMarks';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';
import f from './QueueCut.module.css';

const FIX_COLUMNS = [{ id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true }, { id: 'batches', label: 'Batches', num: true }];

/**
 * The fix queue as an `ItemList`: a status row for the fix drain, its live runs, then the queued areas, split by a cut
 * the drain runs the areas above (docs/scour.md "Fix queue"). Dragging the cut down runs more, up fewer; a queued row
 * drags across it too. Sorted by a column, the list shows its rows in that order with no cut and no drag.
 */
export function FixList({ rows, ledgers, runs, bumped, picked, onPick, sort, onSort, onOrder, onRun, drain }: {
  rows: readonly FixQueueRow[]; ledgers: readonly ListedLedger[]; runs: ReadonlyMap<string, number>; bumped: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
  /** The live drain's pid, null when none runs. */
  drain: number | null;
}) {
  const sides = useMemo(() => fixSidesOf(rows), [rows]);
  const lead = [DRAIN_ROW, ...sides.live];
  const { queued, error, listProps, rowProps, dragging } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, onPick, sort });
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const ledgerOf = new Map(ledgers.map((l) => [l.id, l]));
  if (rows.length === 0 && drain === null) return <p className={s.empty}>Nothing to fix: add areas with <code>skulkr scour queue add</code>.</p>;
  const shown = sortedRows(queued, sort, (id, c) => (c === 'area' ? id : c === 'open' ? byArea.get(id)?.open : byArea.get(id)?.batches));
  const cells = (place: ReactNode, area: ReactNode, figures: ReactNode, live = false) => (
    <span className={`${s.cells} ${f.cells}${live ? ` ${s.live}` : ''}`}>
      <span className={`${s.num} ${s.place}`}>{place}</span>{area}{figures}
    </span>
  );
  const items: ItemListRow[] = [
    {
      id: DRAIN_ROW, muted: drain === null,
      label: cells('', <span className={s.area}>fix drain</span>, <span className={`${s.num} ${drain === null ? s.place : s.fixing}`}>{drain === null ? 'idle' : `running · pid ${drain}`}</span>, true),
    },
    ...sides.live.map((area): ItemListRow => ({
      id: area, selected: area === picked,
      label: cells('▸', <span className={s.area}>{runs.has(area) && <RunTag run={runs.get(area)!} lead />}{area}</span>, <span className={`${s.num} ${s.fixing}`}>{fixingText(byArea.get(area)!)}</span>, true),
    })),
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id);
      const i = queued.indexOf(id);
      return {
        id, selected: id === picked, dragging: dragging(id),
        label: cells(i + 1, <span className={`${s.area} ${s.sized}`}>{bumped.includes(id) && <BumpMark />}<span className={s.name}>{id}</span><StatusMarks spot={row?.spotDefect} ledger={ledgerOf.get(id)} /></span>, <><span className={s.num}>{row?.open ?? '–'}</span><span className={s.num}>{row?.batches ?? '–'}</span></>),
        ...rowProps(id, i),
      };
    }),
  ];
  return (
    <div className={`${s.scroll} ${placeClassFor(queued.length)}`}>
      <QueueHead columns={FIX_COLUMNS} sort={sort} onSort={onSort} />
      {error && <p className={s.error} role="alert">{error}</p>}
      <ItemList
        {...listProps}
        className={f.list}
        rows={items}
        selectionMode="single"
        containerProps={{ 'aria-label': 'Fix queue' }}
        onAction={(id) => id !== DRAIN_ROW && onPick(id)}
      />
    </div>
  );
}
