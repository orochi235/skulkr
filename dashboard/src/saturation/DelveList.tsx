import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { AreaName } from './areaNames';
import { klocText, sizeOf, usd } from './format';
import { KlocTint } from './KlocTint';
import { delveSidesOf, delvingOf } from './queueCut';
import { Figure, PRIORITY_COLUMN, PriorityCell, QueueFrame, queueCells } from './QueueFrame';
import { BumpMark, ExperimentMark, StatusMarks } from './queueMarks';
import { sortedRows, type QueueSort } from './queueOrder';
import type { OrderQueue, QueueColumn } from './QueueRows';
import { STAT_GLYPH } from './HeaderStats';
import { passUnderWayOf } from './LedgerHero';
import { DEFAULT_DELVE_METRIC, queueMetricColumn, queueMetricOf, queueMetricText, SaturationCell, saturationColumn, useQueueMetricColor, useQueuePriority, type PriorityLookup } from './queueMetric';
import { RampTint } from './RampTint';
import type { ListedLedger } from './saturation.types';
import { useQueueCut, type RunAreas } from './useQueueCut';
import { useRowCache } from './rowCache';
import s from './ScourQueue.module.css';

const DELVE_COLUMNS: readonly QueueColumn[] = [
  PRIORITY_COLUMN, { id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true, glyph: STAT_GLYPH.open, tone: 'found' },
  { id: 'closed', label: 'Closed', num: true, glyph: STAT_GLYPH.closed, tone: 'fixed' },
  { id: 'cycles', label: 'Cycles', num: true, glyph: 'ui:loop' },
];

/** A delve row's sortable figures: its priority, its open defects, those closed, the cycles it has been through
 *  (`cycles`, `cycleCountsOf`'s), its saturation, and the chosen `metric`'s value. */
export const delveFigureOf = (ledger: ListedLedger | undefined, column: string, metric = DEFAULT_DELVE_METRIC, area = ledger?.area, priority?: PriorityLookup, cycles?: ReadonlyMap<string, number>): number | null | undefined =>
  column === 'cycles' ? (area !== undefined ? cycles?.get(area) : undefined) : column === 'priority' ? queueMetricOf(column, ledger, area, priority) : column === 'open' ? ledger?.counts.open : column === 'closed' ? ledger?.counts.closed : column === 'saturation' ? queueMetricOf(column, ledger) : column === 'metric' ? queueMetricOf(metric, ledger, area, priority) : undefined;

/** A queued area's row's hover text: its next defect's price where its ledger has one, else that it is ranked at the
 *  project's opening price. */
export const queueTitleOf = (id: string, ledger: ListedLedger | undefined): string =>
  ledger && ledger.occasions >= 2 && ledger.nextUsd !== null
    ? `${id}: next defect ≈ ${usd(ledger.nextUsd)}${ledger.priceBy === 'kloc' ? ' per defect/kloc' : ''}`
    : `${id}: under two passes, ranked at the opening price`;

/** A live delve's status: the pass under way of its most. */
export const delvingText = (l: ListedLedger): string => `pass ${passUnderWayOf(l)}/${l.running?.max ?? '?'}`;

/**
 * The delve queue as an `ItemList`: the live delves, the areas live `scour run`s have planned, then the queued areas,
 * split by a cut the drain delves the areas above (docs/scour.md "Delve queue cut"). Dragging the cut down delves more,
 * up fewer; a queued row drags across it too, and one dropped below it is bumped.
 */
/** What holds a queued area for now, a fix run or another scour; null when nothing does. */
export const lockedText = (ledger: ListedLedger | undefined): string | null =>
  !ledger?.running || delvingOf(ledger.running) ? null : ledger.running.does === 'fix' && ledger.running.run != null ? `locked: fix ${ledger.running.run}` : `locked: ${ledger.running.does ?? 'held'}`;

export function DelveList({ queue, planned, cut, delving, ledgers, cycles, bumped, picked, onPick, sort, onSort, onOrder, onRun, metric = DEFAULT_DELVE_METRIC, onMetric }: {
  /** The cycles each area has been through (`cycleCountsOf`), by area; a dash until the history loads. */
  cycles?: ReadonlyMap<string, number>;
  /** The metric the last column shows (`QUEUE_METRICS`), and a change of it. */
  metric?: string; onMetric?: (id: string) => void;
  queue: readonly string[]; planned: number; cut: readonly string[]; delving: readonly ListedLedger[]; ledgers: readonly ListedLedger[];
  bumped: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
}) {
  // Locked rows (a fix run holds the area) sit below the rest, out of the cut, the drag and the selection; a click on
  // one still shows its panel.
  const byLedger = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const locked = queue.filter((id) => lockedText(byLedger.get(id)) !== null);
  const free = (ids: readonly string[]) => ids.filter((id) => !locked.includes(id));
  const sides = delveSidesOf(free(queue), free(queue.slice(0, planned)).length, free(cut));
  const lead = [...delving.map((l) => l.id), ...sides.planned];
  const byArea = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const priority = useQueuePriority();
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, picked, onPick, sort, onSort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : delveFigureOf(byArea.get(id), c, metric, id, priority, cycles))) });
  const metricColor = useQueueMetricColor(metric, ledgers);
  const saturationColor = useQueueMetricColor('saturation', ledgers);
  const cached = useRowCache();
  const columns = [...DELVE_COLUMNS, saturationColumn(ledgers), queueMetricColumn(metric, onMetric, 'Delve queue metric')];
  if (queue.length === 0 && delving.length === 0) return <p className={s.empty}>Nothing to delve: every area has stopped or is delving.</p>;
  const areaCell = (id: string) => {
    const ledger = byArea.get(id);
    return (
      <span className={`${s.area} ${s.sized}`}>
        {bumped.includes(id) && <BumpMark />}<span className={s.name}><AreaName id={id} /></span><ExperimentMark ledger={ledger} /><StatusMarks ledger={ledger} questions={ledger?.counts.questions} />
        {ledger && sizeOf(ledger) != null && <KlocTint lines={sizeOf(ledger)} className={`${s.size} ${s.lines}`}>({klocText(sizeOf(ledger))}k)</KlocTint>}
        {lockedText(ledger) && <span className={`${s.size} ${s.fixing}`} title={`${id}: ${lockedText(ledger)}; it waits at the bottom, out of the cut and the drag, until then`}>{lockedText(ledger)}</span>}
      </span>
    );
  };
  const figures = (id: string, ledger: ListedLedger | undefined = byArea.get(id)) => {
    return (
      <>
        <Figure tone="found">{ledger?.counts.open ?? '–'}</Figure>
        <Figure tone="fixed">{ledger?.counts.closed ?? '–'}</Figure>
        <Figure>{(ledger ? cycles?.get(ledger.area) : undefined) ?? '–'}</Figure>
        <Figure><SaturationCell ledger={ledger} color={saturationColor} /></Figure>
        <Figure><RampTint color={metricColor(ledger)}>{queueMetricText(metric, ledger, id, priority)}</RampTint></Figure>
      </>
    );
  };
  const items: ItemListRow[] = [
    ...delving.map((l): ItemListRow => ({
      id: l.id, selected: selected(l.id),
      label: queueCells('▸', <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={l.id} /></span><ExperimentMark ledger={byArea.get(l.id) ?? l} /><span className={`${s.size} ${s.fixing}`}>{delvingText(l)}</span></span>, figures(l.id, byArea.get(l.id) ?? l), { title: `${l.id}: delving now`, priority: <PriorityCell priority={priority(l.id)} /> }),
    })),
    ...sides.planned.map((id): ItemListRow => ({
      id, selected: selected(id),
      label: queueCells('·', areaCell(id), figures(id), { title: `${queueTitleOf(id, byArea.get(id))}; planned by a live scour run`, priority: <PriorityCell priority={priority(id)} /> }),
    })),
    ...shown.map((id): ItemListRow => {
      const i = queued.indexOf(id);
      const ledger = byArea.get(id);
      const label = cached(id, [ledger, i, bumped.includes(id), metric, metricColor, saturationColor, priority(id), cycles?.get(id)], () => queueCells(i + 1, areaCell(id), figures(id), { title: queueTitleOf(id, ledger), priority: <PriorityCell priority={priority(id)} /> }));
      return { id, selected: selected(id), dragging: dragging(id), label, ...rowProps(id) };
    }),
  ];
  // Under the queue's end, so a cut dragged to the bottom stays above them.
  const lockedRows: ItemListRow[] = [
    ...locked.map((id): ItemListRow => ({
      id, muted: true, selected: picked === id,
      label: queueCells('', areaCell(id), figures(id), { title: `${id}: ${lockedText(byArea.get(id))}; it rejoins the queue when that ends`, priority: <PriorityCell priority={priority(id)} /> }),
      // A click shows its area's panel (Mike, 2026-12-15) but takes it into no selection or drag.
      rowProps: { onPointerDown: (e) => e.preventDefault(), onClick: (e) => { e.preventDefault(); onPick(id); }, onKeyDown: (e) => e.preventDefault() },
    })),
  ];
  return <QueueFrame label="Delve queue" className={s.delveFigures} columns={columns} sort={sort} onSort={onSort} error={error} rows={items} after={lockedRows} listProps={listProps} queued={queued.length} select={select} />;
}

