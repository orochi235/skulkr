import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { AreaName } from './areaNames';
import { klocText, usd } from './format';
import { KlocTint } from './KlocTint';
import { delveSidesOf } from './queueCut';
import { Figure, QueueFrame, queueCells } from './QueueFrame';
import { BumpMark, ExperimentMark, StatusMarks } from './queueMarks';
import { sortedRows, type QueueSort } from './queueOrder';
import type { OrderQueue, QueueColumn } from './QueueRows';
import { STAT_GLYPH } from './HeaderStats';
import { passUnderWayOf } from './LedgerHero';
import { DEFAULT_DELVE_METRIC, QueueMetricMenu, queueMetricLabel, queueMetricOf, queueMetricText, useQueueMetricColor } from './queueMetric';
import { RampTint } from './RampTint';
import type { ListedLedger } from './saturation.types';
import { SpotGlyph } from './SpotGlyph';
import { useQueueCut, type RunAreas } from './useQueueCut';
import { useRowCache } from './rowCache';
import s from './ScourQueue.module.css';

const DELVE_COLUMNS: readonly QueueColumn[] = [
  { id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true, glyph: STAT_GLYPH.open, tone: 'found' },
  { id: 'fixed', label: 'Fixed', num: true, glyph: STAT_GLYPH.fixed, tone: 'fixed' },
];

/** A delve row's sortable figures: its open defects, those fixed or closed, and the chosen `metric`'s value. */
export const delveFigureOf = (ledger: ListedLedger | undefined, column: string, metric = DEFAULT_DELVE_METRIC): number | null | undefined =>
  column === 'open' ? ledger?.counts.open : column === 'fixed' ? ledger?.counts.fixed : column === 'metric' ? queueMetricOf(metric, ledger) : undefined;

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
export function DelveList({ queue, planned, cut, delving, ledgers, bumped, spotted, picked, onPick, sort, onSort, onOrder, onRun, metric = DEFAULT_DELVE_METRIC, onMetric }: {
  /** The metric the last column shows (`QUEUE_METRICS`), and a change of it. */
  metric?: string; onMetric?: (id: string) => void;
  queue: readonly string[]; planned: number; cut: readonly string[]; delving: readonly ListedLedger[]; ledgers: readonly ListedLedger[];
  bumped: readonly string[]; spotted: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
}) {
  const sides = delveSidesOf(queue, planned, cut);
  const lead = [...delving.map((l) => l.id), ...sides.planned];
  const byArea = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, picked, onPick, sort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : delveFigureOf(byArea.get(id), c, metric))) });
  const metricColor = useQueueMetricColor(metric, ledgers);
  const cached = useRowCache();
  const columns = [...DELVE_COLUMNS, { id: 'metric', label: queueMetricLabel(metric), num: true, head: onMetric && <QueueMetricMenu metric={metric} onMetric={onMetric} label="Delve queue metric" /> }];
  if (queue.length === 0 && delving.length === 0) return <p className={s.empty}>Nothing to delve: every area has stopped or is held.</p>;
  const areaCell = (id: string) => {
    const ledger = byArea.get(id);
    return (
      <span className={`${s.area} ${s.sized}`}>
        {spotted.includes(id) ? <SpotMark /> : bumped.includes(id) && <BumpMark />}<span className={s.name}><AreaName id={id} /></span><ExperimentMark ledger={ledger} /><StatusMarks ledger={ledger} />
        {ledger?.lines != null && <KlocTint lines={ledger.lines} className={`${s.size} ${s.lines}`}>({klocText(ledger.lines)}k)</KlocTint>}
      </span>
    );
  };
  const figures = (id: string, ledger: ListedLedger | undefined = byArea.get(id)) => {
    return (
      <>
        <Figure tone="found">{ledger?.counts.open ?? '–'}</Figure>
        <Figure tone="fixed">{ledger?.counts.fixed ?? '–'}</Figure>
        <Figure><RampTint color={metricColor(ledger)}>{queueMetricText(metric, ledger)}</RampTint></Figure>
      </>
    );
  };
  const items: ItemListRow[] = [
    ...delving.map((l): ItemListRow => ({
      id: l.id, selected: selected(l.id),
      label: queueCells('▸', <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={l.id} /></span><ExperimentMark ledger={byArea.get(l.id) ?? l} /><span className={`${s.size} ${s.fixing}`}>{delvingText(l)}</span></span>, figures(l.id, byArea.get(l.id) ?? l), { title: `${l.id}: delving now` }),
    })),
    ...sides.planned.map((id): ItemListRow => ({
      id, selected: selected(id),
      label: queueCells('·', areaCell(id), figures(id), { title: `${queueTitleOf(id, byArea.get(id))}; planned by a live scour run` }),
    })),
    ...shown.map((id): ItemListRow => {
      const i = queued.indexOf(id);
      const ledger = byArea.get(id);
      const label = cached(id, [ledger, i, spotted.includes(id), bumped.includes(id), metric, metricColor], () => queueCells(i + 1, areaCell(id), figures(id), { title: queueTitleOf(id, ledger) }));
      return { id, selected: selected(id), dragging: dragging(id), label, ...rowProps(id, i) };
    }),
  ];
  return <QueueFrame label="Delve queue" className={s.delveFigures} columns={columns} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} />;
}

/** A row a landed spot fix bumped: a radio button, the map's spot-fix mark, before its area. */
function SpotMark() {
  return (
    <span className={s.bumped} title="Bumped by a landed spot fix" role="img" aria-label="bumped by a spot fix">
      <SpotGlyph />
    </span>
  );
}
