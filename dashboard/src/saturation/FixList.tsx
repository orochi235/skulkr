import { useReorderDragList } from '@weasel-js/ui';
import { ItemList, type ItemListRow } from '@weasel-js/ui/components/ItemList';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { DRAIN_ROW, afterQueueDrag, fixSidesOf, runAboveCut } from './fixCut';
import { QueueHead, type OrderQueue } from './QueueRows';
import { sortedRows, type QueueSort } from './queueOrder';
import { RunTag } from './RunTag';
import type { FixQueueRow } from './saturation.types';
import { BumpMark, fixingText, placeClassFor } from './queueMarks';
import s from './ScourQueue.module.css';
import f from './FixList.module.css';

const FIX_COLUMNS = [{ id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true }, { id: 'batches', label: 'Batches', num: true }];

/** Sets the areas above the fix queue's cut (`skulkr scour queue run`); rejects with the server's reason. */
export type RunAreas = (ids: readonly string[]) => Promise<void>;

/**
 * The fix queue as an `ItemList`: a status row for the fix drain, its live runs, then the queued areas, split by a cut
 * the drain runs the areas above (docs/scour.md "Fix queue"). Dragging the cut down runs more, up fewer; a queued row
 * drags across it too. Sorted by a column, the list shows its rows in that order with no cut and no drag.
 */
export function FixList({ rows, runs, bumped, picked, onPick, sort, onSort, onOrder, onRun, drain }: {
  rows: readonly FixQueueRow[]; runs: ReadonlyMap<string, number>; bumped: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
  /** The live drain's pid, null when none runs. */
  drain: number | null;
}) {
  const sides = useMemo(() => fixSidesOf(rows), [rows]);
  // A move just made, shown until the next rows arrive.
  const [moved, setMoved] = useState<{ run: readonly string[]; rest: readonly string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Each poll brings new rows; only a changed split, the move reaching the server's listing, retires it.
  const split = `${sides.run.join('\n')}\n|\n${sides.rest.join('\n')}`;
  useEffect(() => setMoved(null), [split]);
  const run = moved?.run ?? sides.run;
  const rest = moved?.rest ?? sides.rest;
  const queued = [...run, ...rest];
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const lead = [DRAIN_ROW, ...sides.live];
  const set = (next: { run: readonly string[]; rest: readonly string[] }, calls: Promise<void>[]) => {
    setMoved(next);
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
      set({ run: next.run, rest: queued.filter((id) => !next.run.includes(id)) }, calls);
    },
  });
  const movable = Boolean(onRun) && sort === null;
  const onCuts = (cuts: string[]) => {
    if (!onRun || cuts[0] === undefined) return;
    const shown = [...lead, ...queued];
    const next = runAboveCut(shown, cuts[0], sides.live);
    set({ run: next, rest: queued.filter((id) => !next.includes(id)) }, [onRun(next)]);
  };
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
        id, selected: id === picked, dragging: drag.state.draggedIds?.includes(id),
        label: cells(i + 1, <span className={s.area}>{bumped.includes(id) && <BumpMark />}{id}</span>, <><span className={s.num}>{row?.open ?? '–'}</span><span className={s.num}>{row?.batches ?? '–'}</span></>),
        ...(movable ? { rowProps: { ...drag.rowProps(id, i), 'data-queued': true } } : {}),
      };
    }),
  ];
  const cut = moved ? rest[0] : sides.cut;
  return (
    <div className={`${s.scroll} ${placeClassFor(queued.length)}`}>
      <QueueHead columns={FIX_COLUMNS} sort={sort} onSort={onSort} />
      {error && <p className={s.error} role="alert">{error}</p>}
      <ItemList
        {...(movable ? { ref: drag.containerProps.ref } : {})}
        className={f.list}
        rows={items}
        selectionMode="single"
        containerProps={{ 'aria-label': 'Fix queue' }}
        onAction={(id) => id !== DRAIN_ROW && onPick(id)}
        {...(movable ? {
          onNudge: (id: string, index: number, delta: -1 | 1) => { if (queued.includes(id)) drag.nudge(id, index - lead.length, delta); },
          dropIndex: drag.state.targetIndex === null ? null : drag.state.targetIndex + lead.length,
          ghost: drag.state.ghost,
          cuts: cut ? [cut] : [],
          onCutsChange: onCuts,
          cutLabel: () => 'run above',
          cutBusy: () => moved !== null,
        } : {})}
      />
    </div>
  );
}
