import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { HistoryList } from './HistoryList';
import type { FixQueueRow, ListedLedger, QueueBumps, ScourHistoryRow } from './saturation.types';
import s from './ScourQueue.module.css';
import type { OrderQueue } from './QueueRows';
import { FixList } from './FixList';
import { DelveList } from './DelveList';
import type { RunAreas } from './useQueueCut';
export { fixingText } from './queueMarks';
import type { QueueSort } from './queueOrder';
import { useState } from 'react';

export type QueueMode = 'delve' | 'fix' | 'history';

const MODES = [{ value: 'delve', label: 'Delve' }, { value: 'fix', label: 'Fix' }, { value: 'history', label: 'History' }] as const satisfies readonly { value: QueueMode; label: string }[];

/** A stored queue mode, when it is one. */
export const readQueueMode = (stored: string): QueueMode | undefined => (stored === 'delve' || stored === 'fix' || stored === 'history' ? stored : undefined);

/** The areas a mode's queue numbers, in its order, for the map's numbers. Fix leaves out its live runs, which its list
 *  marks `▸` and numbers none, so the map and the list agree. History numbers none. */
export const queueIdsFor = (mode: QueueMode, queue: readonly string[], fixQueue: readonly FixQueueRow[]): readonly string[] =>
  mode === 'fix' ? fixQueue.filter((r) => !r.running).map((r) => r.area) : mode === 'history' ? [] : queue;

/**
 * Two queues and a history, one shown at a time by the switch in its head: Delve, the areas `scour run` would delve, in
 * its order, each with its size in lines after its name and its defects already known, the `planned` ones a live `scour
 * run` has still to delve first, then those above its cut (`DelveList`); Fix, the fix queue (`skulkr scour queue`), its
 * live runs first (`FixList`); and History, the delves and fix runs done, newest first. A row picks its area. Its column
 * heads scroll with its rows, pinned at the top, so the two share one width, and sort the view by their column; with
 * `onOrder` and no sort, dragging a queued row reorders its queue.
 */
export function ScourQueue({ mode, onMode, queue, planned = 0, cut = [], fixQueue, history = [], ledgers, bumps = NO_BUMPS, picked, onPick, onOrder, onRun, drains = NO_DRAINS }: {
  mode: QueueMode; onMode: (mode: QueueMode) => void;
  queue: readonly string[]; planned?: number;
  /** The areas above the delve queue's cut. */
  cut?: readonly string[];
  fixQueue: readonly FixQueueRow[]; history?: readonly ScourHistoryRow[]; ledgers: readonly ListedLedger[];
  /** The areas `skulkr scour bump` put at each queue's head, each row marked with a bolt. */
  bumps?: QueueBumps;
  picked: string | null; onPick: (id: string) => void;
  /** Sets a queue's order from its head (`skulkr scour bump`); without it, rows don't drag. */
  onOrder?: (head: readonly string[], queue: 'delve' | 'fix') => Promise<void>;
  /** Sets the areas above a queue's cut; without it, no cut is drawn. */
  onRun?: (ids: readonly string[], queue: 'delve' | 'fix') => Promise<void>;
  /** Each queue's live drain's pid, null when none runs. */
  drains?: Drains;
}) {
  const [sorts, setSorts] = useState<Readonly<Record<'delve' | 'fix', QueueSort>>>({ delve: null, fix: null });
  const sortFor = (which: 'delve' | 'fix') => ({ sort: sorts[which], onSort: (sort: QueueSort) => setSorts((was) => ({ ...was, [which]: sort })) });
  const orderFor = (which: 'delve' | 'fix'): OrderQueue | undefined => onOrder && ((head) => onOrder(head, which));
  const runFor = (which: 'delve' | 'fix'): RunAreas | undefined => onRun && ((ids) => onRun(ids, which));
  const delving = liveDelvesOf(ledgers);
  const count = mode === 'fix' ? fixQueue.length : mode === 'history' ? history.length : delving.length + queue.length;
  return (
    <section className={s.pane} aria-label="Scour queue">
      <header className={s.head}>
        <h2 className={s.title}>Queue</h2>
        <SegmentedBar aria-label="Queue mode" size="sm" items={MODES} value={mode} onChange={(v) => v && onMode(v)} />
        <span className={s.count}>{count.toLocaleString('en-US')} {mode === 'history' ? 'runs' : 'areas'}</span>
      </header>
      {mode === 'history' ? <HistoryList rows={history} picked={picked} onPick={onPick} /> : mode === 'fix'
        ? <FixList rows={fixQueue} ledgers={ledgers} runs={fixRunsOf(ledgers)} bumped={bumps.fix} picked={picked} onPick={onPick} onOrder={orderFor('fix')} onRun={runFor('fix')} drain={drains.fix} {...sortFor('fix')} />
        : <DelveList queue={queue} planned={planned} cut={cut} delving={delving} ledgers={ledgers} bumped={bumps.delve} spotted={bumps.spot ?? []} picked={picked} onPick={onPick} onOrder={orderFor('delve')} onRun={runFor('delve')} drain={drains.delve} {...sortFor('delve')} />}
    </section>
  );
}

/** The ledgers a live delve holds, which the delve queue leaves out: the Delve list heads them, marked `▸`, as Fix does its
 *  live runs, so an area stays under Delve until its delve ends. */
export const liveDelvesOf = (ledgers: readonly ListedLedger[]): readonly ListedLedger[] =>
  ledgers.filter((l) => l.id === l.area && l.running?.does === 'delve');

const NO_BUMPS: QueueBumps = { delve: [], fix: [] };

/** Each queue's live drain's pid, null when none runs. */
export interface Drains { fix: number | null; delve: number | null }

const NO_DRAINS: Drains = { fix: null, delve: null };

/** Each area's live fix run's number, by area. */
const fixRunsOf = (ledgers: readonly ListedLedger[]): ReadonlyMap<string, number> =>
  new Map(ledgers.flatMap((l) => (l.running?.does === 'fix' && l.running.run != null ? [[l.id, l.running.run] as const] : [])));
