import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { markedBumpsOf } from './bumpOverlay';
import type { FixQueueRow, ListedLedger, QueueBumps, QueueKind, ScourHistoryRow, SplitQueueRow, TriageAsk, TriageQueueRow } from './saturation.types';
import { cycleCountsOf } from './cycleCounts';
import s from './ScourQueue.module.css';
import type { OrderQueue } from './QueueRows';
import { FixList } from './FixList';
import { DelveList } from './DelveList';
import { SplitList } from './SplitList';
import { TriageList } from './TriageList';
import type { RunAreas } from './useQueueCut';
export { fixingCellsOf } from './queueMarks';
import { readQueueSort, type QueueSort } from './queueOrder';
import { useEffect, useMemo, useRef } from 'react';
import { useViewerChoice } from '@dash/audits/viewerPref';
import { DEFAULT_DELVE_METRIC, DEFAULT_FIX_METRIC, QueueTiersProvider, readQueueMetric } from './queueMetric';
import { delvingOf } from './queueCut';

export type QueueMode = QueueKind;

const MODES = [{ value: 'delve', label: 'Delve' }, { value: 'triage', label: 'Triage' }, { value: 'fix', label: 'Fix' }, { value: 'split', label: 'Split' }] as const satisfies readonly { value: QueueMode; label: string }[];

/** A stored queue mode, when it is one. */
export const readQueueMode = (stored: string): QueueMode | undefined => (stored === 'delve' || stored === 'fix' || stored === 'split' || stored === 'triage' ? stored : undefined);

/** The modes the switch offers: Split only while a parent waits to split or its drain runs, Triage only while an area
 *  waits for triage or its drain runs. */
export const modesFor = (splitting: boolean, triaging = false) => MODES.filter((m) => (m.value !== 'split' || splitting) && (m.value !== 'triage' || triaging));

/** The areas a mode's queue numbers, in its order, for the map's numbers. Fix leaves out its live runs, which its list
 *  marks `▸` and numbers none, so the map and the list agree. History numbers none. */
export const queueIdsFor = (mode: QueueMode, queue: readonly string[], fixQueue: readonly FixQueueRow[], splitQueue: readonly SplitQueueRow[] = [], triageQueue: readonly TriageQueueRow[] = []): readonly string[] =>
  mode === 'fix' ? fixQueue.filter((r) => !r.running).map((r) => r.area) : mode === 'split' ? splitQueue.map((r) => r.area) : mode === 'triage' ? triageQueue.map((r) => r.area) : queue;

/**
 * Three queues, one shown at a time by the switch in its head: Delve, the areas `scour run` would delve, in
 * its order, each with its size in lines after its name and its defects already known, the `planned` ones a live `scour
 * run` has still to delve first, then those above its cut (`DelveList`); Fix, the fix queue (`skulkr scour queue`), its
 * live runs first (`FixList`); and Split, the delved parents waiting to split. A row picks its area. Its column
 * heads scroll with its rows, pinned at the top, so the two share one width, and sort the view by their column; with
 * `onOrder` and no sort, dragging a queued row reorders its queue.
 */
export function ScourQueue({ mode: chosen, onMode, queue, planned = 0, cut = [], fixQueue, splitQueue = [], triageQueue = [], triageAsk = [], ledgers, bumps = NO_BUMPS, picked, onPick, onOrder, onRun, drains = NO_DRAINS, reveal = 0, tiers = null, history }: {
  /** The history, from which the delve queue counts each area's cycles; none, its column shows dashes. */
  history?: readonly ScourHistoryRow[];
  mode: QueueMode; onMode: (mode: QueueMode) => void;
  queue: readonly string[]; planned?: number;
  /** The areas above the delve queue's cut. */
  cut?: readonly string[];
  fixQueue: readonly FixQueueRow[];
  /** The delved parents waiting to split. */
  splitQueue?: readonly SplitQueueRow[];
  /** The areas waiting for the triage stage. */
  triageQueue?: readonly TriageQueueRow[];
  /** What triage asks a person to decide, listed under the triage queue. */
  triageAsk?: readonly TriageAsk[];
  ledgers: readonly ListedLedger[];
  /** The areas `skulkr scour bump` put at each queue's head, each row marked with a bolt. */
  bumps?: QueueBumps;
  picked: string | null; onPick: (id: string) => void;
  /** Sets a queue's order from its head (`skulkr scour bump`); without it, rows don't drag. */
  onOrder?: (head: readonly string[], queue: 'delve' | 'fix', keep?: readonly string[]) => Promise<void>;
  /** Sets the areas above a queue's cut; without it, no cut is drawn. */
  onRun?: (ids: readonly string[], queue: QueueKind) => Promise<void>;
  /** Each queue's live drain's pid, null when none runs. */
  drains?: Drains;
  /** Raised when a bump outside the list moves the picked area: the list scrolls it into view, or to its head with
   *  none picked, as the bump lands and again as the listing catches up. */
  reveal?: number;
  /** The tenant's tiers by area, which the priority metric reads; null until they load. */
  tiers?: Readonly<Record<string, string>> | null;
}) {
  const [fixMetric, setFixMetric] = useViewerChoice('saturation.fixMetric', DEFAULT_FIX_METRIC, readQueueMetric);
  const [delveMetric, setDelveMetric] = useViewerChoice('saturation.delveMetric', DEFAULT_DELVE_METRIC, readQueueMetric);
  const sorts = {
    delve: useViewerChoice<QueueSort>('saturation.sort.delve', null, readQueueSort, JSON.stringify),
    fix: useViewerChoice<QueueSort>('saturation.sort.fix', null, readQueueSort, JSON.stringify),
    split: useViewerChoice<QueueSort>('saturation.sort.split', null, readQueueSort, JSON.stringify),
    triage: useViewerChoice<QueueSort>('saturation.sort.triage', null, readQueueSort, JSON.stringify),
  };
  const splitting = splitQueue.length > 0 || drains.split != null;
  const triaging = triageQueue.length > 0 || triageAsk.length > 0 || drains.triage != null;
  // Split hides while nothing waits to split, and Triage while nothing waits for triage; a stored choice of either
  // shows Delve until something does.
  const mode = (chosen === 'split' && !splitting) || (chosen === 'triage' && !triaging) ? 'delve' : chosen;
  const sortFor = (which: QueueKind) => ({ sort: sorts[which][0], onSort: sorts[which][1] });
  const orderFor = (which: 'delve' | 'fix'): OrderQueue | undefined => onOrder && ((head, keep) => onOrder(head, which, keep));
  const runFor = (which: QueueKind): RunAreas | undefined => onRun && ((ids) => onRun(ids, which));
  const delving = liveDelvesOf(ledgers);
  const pane = useRef<HTMLElement>(null);
  const revealedAt = useRef(0);
  useEffect(() => { if (reveal) revealedAt.current = Date.now(); }, [reveal]);
  useEffect(() => {
    if (!reveal || Date.now() - revealedAt.current > REVEAL_MS) return;
    const row = pane.current?.querySelector<HTMLElement>(':is([role="option"], [role="row"])[aria-selected="true"]');
    if (row) row.scrollIntoView({ block: 'nearest' });
    else pane.current?.querySelector<HTMLElement>(':is([role="option"], [role="row"])[aria-selected]')?.scrollIntoView({ block: 'nearest' });
  }, [reveal, mode, queue, fixQueue]);
  const cycles = useMemo(() => (history ? cycleCountsOf(history, ledgers) : undefined), [history, ledgers]);
  const count = mode === 'fix' ? fixQueue.length : mode === 'split' ? splitQueue.length : mode === 'triage' ? triageQueue.length : delving.length + queue.length;
  return (
    <QueueTiersProvider value={tiers}>
    <section ref={pane} className={s.pane} aria-label="Scour queue">
      <header className={s.head}>
        <h2 className={s.title}>Queue</h2>
        <SegmentedBar aria-label="Queue mode" size="sm" items={modesFor(splitting, triaging)} value={mode} onChange={(v) => v && onMode(v)} />
        <span className={s.count}>{count.toLocaleString('en-US')} {mode === 'split' ? 'parents' : 'areas'}</span>
        <DrainState drain={drains[mode] ?? null} />
      </header>
      {mode === 'triage'
        ? <TriageList rows={triageQueue} ledgers={ledgers} asks={triageAsk} picked={picked} onPick={onPick} onRun={runFor('triage')} {...sortFor('triage')} />
        : mode === 'split'
        ? <SplitList rows={splitQueue} picked={picked} onPick={onPick} onRun={runFor('split')} {...sortFor('split')} />
        : mode === 'fix'
        ? <FixList rows={fixQueue} ledgers={ledgers} runs={fixRunsOf(ledgers)} bumped={markedBumpsOf(bumps, 'fix')} picked={picked} onPick={onPick} onOrder={orderFor('fix')} onRun={runFor('fix')} metric={fixMetric} onMetric={setFixMetric} {...sortFor('fix')} />
        : <DelveList cycles={cycles} queue={queue} planned={planned} cut={cut} delving={delving} ledgers={ledgers} bumped={markedBumpsOf(bumps, 'delve')} picked={picked} onPick={onPick} onOrder={orderFor('delve')} onRun={runFor('delve')} metric={delveMetric} onMetric={setDelveMetric} {...sortFor('delve')} />}
    </section>
    </QueueTiersProvider>
  );
}

/** The ledgers a live delve holds, which the delve queue leaves out: the Delve list heads them, marked `▸`, as Fix does its
 *  live runs, so an area stays under Delve until its delve ends. */
export const liveDelvesOf = (ledgers: readonly ListedLedger[]): readonly ListedLedger[] =>
  ledgers.filter((l) => l.id === l.area && delvingOf(l.running));

/** How long after a bump a changed queue scrolls its row into view again, while the listing catches up. */
const REVEAL_MS = 5_000;

const NO_BUMPS: QueueBumps = { delve: [], fix: [] };

/** Each queue's live drain's pid, null when none runs. */
export interface Drains { fix: number | null; delve: number | null; split?: number | null; triage?: number | null }

const NO_DRAINS: Drains = { fix: null, delve: null };

/** A queue's drain in the queue's head: a dot lit while it runs, its pid on hover. */
function DrainState({ drain }: { drain: number | null }) {
  return (
    <span className={`${s.drain}${drain === null ? '' : ` ${s.draining}`}`} title={drain === null ? 'drain idle' : `drain running · pid ${drain}`}>
      drain
    </span>
  );
}

/** Each area's live fix run's number, by area. */
const fixRunsOf = (ledgers: readonly ListedLedger[]): ReadonlyMap<string, number> =>
  new Map(ledgers.flatMap((l) => (l.running?.does === 'fix' && l.running.run != null ? [[l.id, l.running.run] as const] : [])));
