import type { ItemListRow } from '@weasel-js/ui/components/ItemList';
import { useMemo } from 'react';
import { AreaName } from './areaNames';
import { agoText } from './format';
import type { QueueColumn } from './QueueRows';
import { useAreaPriority } from './areaTiers';
import { Figure, PRIORITY_COLUMN, PriorityCell, QueueFrame, queueCells } from './QueueFrame';
import { AreaBadges, ExperimentMark } from './queueMarks';
import { sortedRows, type QueueSort } from './queueOrder';
import type { ListedLedger, TriageAsk, TriageQueueRow } from './saturation.types';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';

const TRIAGE_COLUMNS: readonly QueueColumn[] = [PRIORITY_COLUMN, { id: 'area', label: 'Area' }, { id: 'awaiting', label: 'Awaiting', num: true, tone: 'found' }, { id: 'unread', label: 'Unread', num: true }];

/** A waiting area's hover text: what it holds for triage, and what holds it. */
export const triageTitleOf = (r: TriageQueueRow): string =>
  `${r.area}: ${r.awaiting} awaiting a ruling, ${r.unread} unread for a shared cause${r.held === 'triage' ? `; triaging now${r.since ? `, since ${r.since}` : ''}` : r.held ? `; held by a ${r.held} until it ends` : ''}`;

/** The ask list by area, in the order each area was first asked: its defects, and each ask's why on a line. */
export const asksByAreaOf = (asks: readonly TriageAsk[]): { area: string; ids: string[]; whys: string[] }[] => {
  const out = new Map<string, { area: string; ids: string[]; whys: string[] }>();
  for (const a of asks) {
    const at = out.get(a.area) ?? { area: a.area, ids: [], whys: [] };
    at.ids.push(...a.ids);
    at.whys.push(`${a.ids.join(' ')}: ${a.why}${a.unsettled ? ` (no rule settles it: ${a.unsettled})` : ''}`);
    out.set(a.area, at);
  }
  return [...out.values()];
};

/**
 * The triage queue (docs/scour.md "Triage"): the areas a triage job is working on, marked `▸`, then those holding
 * defects awaiting a ruling or unread for a shared cause, cut as the other queues are; the drain triages those above the
 * cut, each as soon as nothing holds it. Each area wears the badges it has in the delve queue. Under them, what triage asked a person to decide, by area.
 */
export function TriageList({ rows, ledgers = NO_LEDGERS, asks = NO_ASKS, picked, onPick, sort, onSort, onRun, now = Date.now() }: {
  rows: readonly TriageQueueRow[]; ledgers?: readonly ListedLedger[]; asks?: readonly TriageAsk[]; picked: string | null; onPick: (pick: string | null) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onRun: RunAreas | undefined; now?: number;
}) {
  const lead = useMemo(() => rows.filter((r) => r.held === 'triage').map((r) => r.area), [rows]);
  const run = rows.filter((r) => r.run && r.held !== 'triage').map((r) => r.area);
  const rest = rows.filter((r) => !r.run && r.held !== 'triage').map((r) => r.area);
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const ledgerOf = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const priority = useAreaPriority();
  const { queued, shown, error, listProps, rowProps, dragging, selected, select } = useQueueCut({ run, rest, lead, onRun, onOrder: undefined, picked, onPick, sort, onSort, view: (ids) => sortedRows(ids, sort, (id, c) => (c === 'area' ? id : c === 'priority' ? priority(id) : c === 'awaiting' ? byArea.get(id)?.awaiting : byArea.get(id)?.unread)) });
  const asked = useMemo(() => asksByAreaOf(asks), [asks]);
  if (rows.length === 0 && asked.length === 0) return <p className={s.empty}>Nothing waits for triage.</p>;
  const figures = (row: TriageQueueRow) => <><Figure tone="found">{row.awaiting}</Figure><Figure>{row.unread}</Figure></>;
  const items: ItemListRow[] = [
    ...lead.map((id): ItemListRow => {
      const row = byArea.get(id)!;
      return {
        id, selected: selected(id),
        label: queueCells('▸', <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={id} /></span><ExperimentMark ledger={ledgerOf.get(id)} /><span className={`${s.size} ${s.fixing}`}>triaging{row.since ? ` · ${agoText(row.since, now).replace(/ ago$/, '')}` : ''}</span></span>, figures(row), { title: triageTitleOf(row), priority: <PriorityCell priority={priority(id)} /> }),
      };
    }),
    ...shown.map((id): ItemListRow => {
      const row = byArea.get(id)!;
      const i = queued.indexOf(id);
      return {
        id, selected: selected(id), dragging: dragging(id),
        label: queueCells(i + 1, <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={id} /></span><AreaBadges ledger={ledgerOf.get(id)} />{row.held && <span className={s.size}>held · {row.held}</span>}</span>, figures(row), { title: triageTitleOf(row), priority: <PriorityCell priority={priority(id)} /> }),
        ...rowProps(id),
      };
    }),
  ];
  const tail: ItemListRow[] = asked.map(({ area, ids, whys }) => ({
    id: area, selected: selected(area),
    label: queueCells('?', <span className={`${s.area} ${s.sized}`}><span className={s.name}><AreaName id={area} /></span><AreaBadges ledger={ledgerOf.get(area)} /><span className={s.size}>{ids.join(' ')}</span></span>, <><Figure tone="asked">{ids.length}</Figure><Figure>–</Figure></>, { title: `Triage asks a person to decide:\n${whys.join('\n')}`, priority: <PriorityCell priority={priority(area)} /> }),
  }));
  return <QueueFrame label="Triage queue" className={s.triageFigures} columns={TRIAGE_COLUMNS} sort={sort} onSort={onSort} error={error} rows={items} listProps={listProps} queued={queued.length} select={select} tail={{ label: 'Asks a person', rows: tail }} />;
}

const NO_LEDGERS: readonly ListedLedger[] = [];
const NO_ASKS: readonly TriageAsk[] = [];
