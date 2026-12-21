import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { AreaName } from './areaNames';
import type { QueueColumn } from './QueueRows';
import { Figure, QueueFrame, queueCells } from './QueueFrame';
import { sortedRows, type QueueSort } from './queueOrder';
import type { TriageQueueRow } from './saturation.types';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';

const TRIAGE_COLUMNS: readonly QueueColumn[] = [{ id: 'area', label: 'Area' }, { id: 'awaiting', label: 'Awaiting', num: true, tone: 'found' }, { id: 'unread', label: 'Unread', num: true }];

/** A waiting area's hover text: what it holds for triage, and what holds it. */
export const triageTitleOf = (r: TriageQueueRow): string =>
  `${r.area}: ${r.awaiting} awaiting a ruling, ${r.unread} unread for a shared cause${r.held ? `; held by a ${r.held} until it ends` : ''}`;

/**
 * The triage queue (docs/scour.md "Triage"): the areas holding defects awaiting a ruling or unread for a shared cause,
 * cut as the other queues are; the drain triages those above the cut, each as soon as nothing holds it.
 */
export function TriageList({ rows, picked, onPick, sort, onSort, onRun }: {
  rows: readonly TriageQueueRow[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onRun: RunAreas | undefined;
}) {
  const run = rows.filter((r) => r.run).map((r) => r.area);
  const rest = rows.filter((r) => !r.run).map((r) => r.area);
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run, rest, lead: NO_LEAD, onRun, onOrder: undefined, picked, onPick, sort, onSort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : c === 'awaiting' ? byArea.get(id)?.awaiting : byArea.get(id)?.unread)) });
  if (rows.length === 0) return <p className={s.empty}>Nothing waits for triage.</p>;
  const items: ItemListRow[] = shown.map((id): ItemListRow => {
    const row = byArea.get(id)!;
    const i = queued.indexOf(id);
    return {
      id, selected: selected(id), dragging: dragging(id),
      label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={id} /></span>{row.held && <span className={s.size}>held · {row.held}</span>}</span>, <><Figure tone="found">{row.awaiting}</Figure><Figure>{row.unread}</Figure></>, { title: triageTitleOf(row) }),
      ...rowProps(id),
    };
  });
  return <QueueFrame label="Triage queue" columns={TRIAGE_COLUMNS} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} />;
}

const NO_LEAD: readonly string[] = [];
