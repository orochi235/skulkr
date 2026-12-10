import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { useMemo } from 'react';
import { fixSidesOf, unqueuedOf } from './queueCut';
import type { OrderQueue, QueueColumn } from './QueueRows';
import { STAT_GLYPH } from './HeaderStats';
import { Figure, QueueFrame, queueCells } from './QueueFrame';
import { sortedRows, type QueueSort } from './queueOrder';
import { AreaName } from './areaNames';
import { RunTag } from './RunTag';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import { BumpMark, ExperimentMark, StatusMarks, fixingCellsOf } from './queueMarks';
import { useQueueCut, type RunAreas } from './useQueueCut';
import { DEFAULT_FIX_METRIC, QueueMetricMenu, queueMetricLabel, queueMetricOf, queueMetricText, useQueueMetricColor } from './queueMetric';
import { RampTint } from './RampTint';
import s from './ScourQueue.module.css';

/** A row's area's open defects: a live row's run counts its own, so it gives the area's beside them. */
const openOf = (row: FixQueueRow | undefined) => (row?.running ? row.areaOpen : row?.open) ?? null;

const FIX_COLUMNS: readonly QueueColumn[] = [
  { id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true, glyph: STAT_GLYPH.open, tone: 'found' },
  { id: 'questions', label: 'Questions', num: true, glyph: STAT_GLYPH.questions, tone: 'asked' },
  { id: 'fixed', label: 'Fixed', num: true, glyph: STAT_GLYPH.fixed, tone: 'fixed' },
];

/** A fix row's sortable figures: its area's open defects that wait on no question, its open questions
 *  (`DefectState.held`), and its defects fixed or closed. */
export const fixFigureOf = (row: FixQueueRow | undefined, ledger: ListedLedger | undefined, column: string): number | null | undefined => {
  const questions = ledger?.counts.questions;
  if (column === 'questions') return questions;
  if (column === 'fixed') return ledger?.counts.fixed;
  if (column !== 'open') return undefined;
  const open = row ? openOf(row) : ledger?.counts.open;
  return open == null ? open : Math.max(0, open - (questions ?? 0));
};


/**
 * The fix queue as an `ItemList`: its live runs, then the queued areas, split by a cut the drain runs the areas above
 * (docs/scour.md "Fix queue"). Dragging the cut down runs more, up fewer; a queued row drags across it too. Sorted by a
 * column, each side of the cut is sorted on its own; the cut still drags, and no row does.
 */
export function FixList({ rows, ledgers, runs, bumped, picked, onPick, sort, onSort, onOrder, onRun, metric = DEFAULT_FIX_METRIC, onMetric }: {
  /** The metric the last column shows (`QUEUE_METRICS`), and a change of it. */
  metric?: string; onMetric?: (id: string) => void;
  rows: readonly FixQueueRow[]; ledgers: readonly ListedLedger[]; runs: ReadonlyMap<string, number>; bumped: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
}) {
  const sides = useMemo(() => fixSidesOf(rows), [rows]);
  const lead = sides.live;
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const ledgerOf = new Map(ledgers.map((l) => [l.id, l]));
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, picked, onPick, sort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : c === 'metric' ? queueMetricOf(metric, ledgerOf.get(id)) : fixFigureOf(byArea.get(id), ledgerOf.get(id), c))) });
  const metricColor = useQueueMetricColor(metric, ledgers);
  const figures = (id: string) => <>{FIX_COLUMNS.slice(1).map((c) => <Figure key={c.id} tone={c.tone}>{fixFigureOf(byArea.get(id), ledgerOf.get(id), c.id) ?? '–'}</Figure>)}<Figure><RampTint color={metricColor(ledgerOf.get(id))}>{queueMetricText(metric, ledgerOf.get(id))}</RampTint></Figure></>;
  const columns = [...FIX_COLUMNS, { id: 'metric', label: queueMetricLabel(metric), num: true, head: onMetric && <QueueMetricMenu metric={metric} onMetric={onMetric} label="Fix queue metric" /> }];
  const unqueued = useMemo(() => unqueuedOf(rows, ledgers), [rows, ledgers]);
  if (rows.length === 0 && unqueued.length === 0) return <p className={s.empty}>Nothing to fix: add areas with <code>skulkr scour queue add</code>.</p>;
  const tail: ItemListRow[] = unqueued.map(({ area, why }) => ({
    id: area, selected: selected(area),
    label: queueCells('·', <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={area} /></span><span className={s.size}>{why}</span></span>, figures(area), { title: `${area}: open defects, ${why}` }),
  }));
  const items: ItemListRow[] = [
    ...sides.live.map((area): ItemListRow => {
      const live = fixingCellsOf(byArea.get(area)!);
      return {
        id: area, selected: selected(area),
        label: queueCells('▸', <span className={`${s.area} ${s.sized}`}>{runs.has(area) && <RunTag run={runs.get(area)!} lead />}<span className={s.name}><AreaName id={area} /></span><ExperimentMark ledger={ledgerOf.get(area)} /><span className={`${s.size} ${s.fixing}`}>{live.step}{live.defects ? ` ${live.defects}` : ''}</span></span>, figures(area), { title: `${area}: fixing now` }),
      };
    }),
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id);
      const i = queued.indexOf(id);
      return {
        id, selected: selected(id), dragging: dragging(id),
        label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}>{bumped.includes(id) && <BumpMark />}<span className={s.name}><AreaName id={id} /></span><ExperimentMark ledger={ledgerOf.get(id)} /><StatusMarks spot={row?.spotDefect} ledger={ledgerOf.get(id)} /></span>, figures(id)),
        ...rowProps(id, i),
      };
    }),
  ];
  return <QueueFrame label="Fix queue" className={s.fixFigures} columns={columns} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} tail={{ label: 'Not queued', rows: tail }} />;
}
