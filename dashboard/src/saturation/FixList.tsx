import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { Fragment, useMemo } from 'react';
import { fixSidesOf, unqueuedOf } from './queueCut';
import type { OrderQueue, QueueColumn } from './QueueRows';
import { STAT_GLYPH, toneClassOf } from './HeaderStats';
import { useAreaPriority } from './areaTiers';
import { Figure, PRIORITY_COLUMN, PriorityCell, QueueFrame, queueCells } from './QueueFrame';
import { sortedRows, type QueueSort } from './queueOrder';
import { AreaName } from './areaNames';
import { countsOfTally } from './fixStatus';
import { runGroupsOf, sharedPrefixOf } from './runGroups';
import { RunTag } from './RunTag';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { BumpMark, ExperimentMark, StatusMarks, fixingCellsOf } from './queueMarks';
import { useQueueCut, type RunAreas } from './useQueueCut';
import { DEFAULT_FIX_METRIC, queueMetricColumn, queueMetricOf, queueMetricText, SaturationCell, saturationColumn, useQueueMetricColor } from './queueMetric';
import { RampTint } from './RampTint';
import s from './ScourQueue.module.css';

const FIX_COLUMNS: readonly QueueColumn[] = [
  PRIORITY_COLUMN, { id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true, glyph: STAT_GLYPH.open, tone: 'found' },
  { id: 'questions', label: 'Questions', num: true, glyph: STAT_GLYPH.questions, tone: 'asked' },
  { id: 'closed', label: 'Closed', num: true, glyph: STAT_GLYPH.closed, tone: 'fixed' },
];

/** A fix row's sortable figures, from its area's served tally (the row's, else its ledger's for an area the queue has
 *  no row for): its open defects that wait on no question, its open questions, those fixed on a branch not yet landed,
 *  and those closed. */
export const fixFigureOf = (row: FixQueueRow | undefined, ledger: ListedLedger | undefined, column: string): number | null | undefined => {
  const tally = row?.tally ?? ledger?.tally;
  if (!tally) return undefined;
  const c = countsOfTally(tally);
  return column === 'open' ? c.open - c.questions : column === 'questions' ? c.questions : column === 'unlanded' ? c.unlanded : column === 'closed' ? c.closed : undefined;
};


/**
 * The fix queue as an `ItemList`: its live runs, then the queued areas, split by a cut the drain runs the areas above
 * (docs/scour.md "Fix queue"). Dragging the cut down runs more, up fewer; a queued row drags across it too. Sorted by a
 * column, each side of the cut is sorted on its own, and a drop sets the order as drawn (`useQueueCut`).
 */
export function FixList({ rows, ledgers, runs, bumped, picked, onPick, sort, onSort, onOrder, onRun, metric = DEFAULT_FIX_METRIC, onMetric }: {
  /** The metric the last column shows (`QUEUE_METRICS`), and a change of it. */
  metric?: string; onMetric?: (id: string) => void;
  rows: readonly FixQueueRow[]; ledgers: readonly ListedLedger[]; runs: ReadonlyMap<string, number>; bumped: readonly string[]; picked: string | null; onPick: (pick: string | null) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
}) {
  const sides = useMemo(() => fixSidesOf(rows), [rows]);
  // One live row per fix run, led by its first area: a run over several areas fixes them together.
  const liveRuns = useMemo(() => runGroupsOf(sides.live, (area) => runs.get(area)), [sides.live, runs]);
  const lead = useMemo(() => liveRuns.map((areas) => areas[0]!), [liveRuns]);
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const ledgerOf = new Map(ledgers.map((l) => [l.id, l]));
  const priority = useAreaPriority();
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, picked, onPick, sort, onSort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : c === 'priority' ? priority(id) : c === 'metric' ? queueMetricOf(metric, ledgerOf.get(id), id, priority) : c === 'saturation' ? queueMetricOf(c, ledgerOf.get(id)) : fixFigureOf(byArea.get(id), ledgerOf.get(id), c))) });
  const metricColor = useQueueMetricColor(metric, ledgers);
  const saturationColor = useQueueMetricColor('saturation', ledgers);
  // A row's figures summed over its areas; saturation and the metric, a share or a price, only for a row of one.
  const sumOf = (ids: readonly string[], column: string) => {
    const each = ids.map((id) => fixFigureOf(byArea.get(id), ledgerOf.get(id), column));
    return each.every((n) => n == null) ? null : each.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  };
  // Closed carries the fixes not yet landed as a +N, as the header's closed does.
  const unlandedOf = (ids: readonly string[]) => { const n = sumOf(ids, 'unlanded') ?? 0; return n > 0 && <span className={toneClassOf('unlanded')} title={`${n} fixed, not landed`}>+{n}</span>; };
  const figures = (ids: readonly string[]) => <>{FIX_COLUMNS.slice(2).map((c) => <Figure key={c.id} tone={c.tone}>{sumOf(ids, c.id) ?? '–'}{c.id === 'closed' && unlandedOf(ids)}</Figure>)}<Figure>{ids.length === 1 ? <SaturationCell ledger={ledgerOf.get(ids[0]!)} color={saturationColor} /> : '–'}</Figure><Figure>{ids.length === 1 ? <RampTint color={metricColor(ledgerOf.get(ids[0]!))}>{queueMetricText(metric, ledgerOf.get(ids[0]!), ids[0], priority)}</RampTint> : '–'}</Figure></>;
  const columns = [...FIX_COLUMNS, saturationColumn(ledgers), queueMetricColumn(metric, onMetric, 'Fix queue metric')];
  const unqueued = useMemo(() => unqueuedOf(rows, ledgers), [rows, ledgers]);
  if (rows.length === 0 && unqueued.length === 0) return <p className={s.empty}>Nothing to fix: add areas with <code>skulkr scour fix add</code>.</p>;
  const tail: ItemListRow[] = unqueued.map(({ area, why }) => ({
    id: area, selected: selected(area),
    label: queueCells('·', <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={area} /></span><span className={s.size}>{why}</span></span>, figures([area]), { title: `${area}: open defects, ${why}`, priority: <PriorityCell priority={priority(area)} /> }),
  }));
  const items: ItemListRow[] = [
    ...liveRuns.map((areas): ItemListRow => {
      const area = areas[0]!;
      const live = fixingCellsOf(byArea.get(area)!);
      const shared = sharedPrefixOf(areas);
      const names = areas.map((a, i) => <Fragment key={a}>{i > 0 && ', '}<AreaName id={a} shown={i > 0 ? a.slice(shared.length) : a} /></Fragment>);
      return {
        id: area, selected: selected(area),
        label: queueCells('▸', <span className={`${s.area} ${s.sized}`}>{runs.has(area) && <RunTag run={runs.get(area)!} lead />}<span className={s.name}>{names}</span><ExperimentMark ledger={ledgerOf.get(area)} /><span className={`${s.size} ${s.fixing}`}>{live.step}{live.defects ? ` ${live.defects}` : ''}</span></span>, figures(areas), { title: `${areas.join(', ')}: fixing now`, priority: <PriorityCell priority={areas.length === 1 ? priority(area) : null} /> }),
      };
    }),
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id);
      const i = queued.indexOf(id);
      return {
        id, selected: selected(id), dragging: dragging(id),
        label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}>{bumped.includes(id) && <BumpMark />}<span className={s.name}><AreaName id={id} /></span><ExperimentMark ledger={ledgerOf.get(id)} /><StatusMarks spot={row?.spotDefect} ledger={ledgerOf.get(id)} questions={fixFigureOf(row, ledgerOf.get(id), 'questions')} untriaged={row?.untriaged} /></span>, figures([id]), { priority: <PriorityCell priority={priority(id)} /> }),
        ...rowProps(id),
      };
    }),
  ];
  return <QueueFrame label="Fix queue" className={s.fixFigures} columns={columns} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} tail={{ label: 'Not queued', rows: tail }} />;
}
