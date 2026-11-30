import { Icon } from '@weasel-js/ui/components/Icon';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { icon } from '@dash/icons.gen';
import { linesText, usd } from './format';
import { HistoryList } from './HistoryList';
import { KlocTint } from './KlocTint';
import type { FixQueueRow, ListedLedger, QueueBumps, ScourHistoryRow } from './saturation.types';
import s from './ScourQueue.module.css';
import { RunTag } from './RunTag';
import { QueueHead, useQueueDrag, type OrderQueue } from './QueueRows';
import { sortedRows, type QueueSort } from './queueOrder';
import { useMemo, useState } from 'react';

export type QueueMode = 'delve' | 'fix' | 'history';

const MODES = [{ value: 'delve', label: 'Delve' }, { value: 'fix', label: 'Fix' }, { value: 'history', label: 'History' }] as const satisfies readonly { value: QueueMode; label: string }[];

/** A stored queue mode, when it is one. */
export const readQueueMode = (stored: string): QueueMode | undefined => (stored === 'delve' || stored === 'fix' || stored === 'history' ? stored : undefined);

/** A queued area's row's hover text: its next defect's price where its ledger has one, else that it is ranked at the
 *  project's opening price. */
export const queueTitleOf = (id: string, ledger: ListedLedger | undefined): string =>
  ledger && ledger.occasions >= 2 && ledger.nextUsd !== null
    ? `${id}: next defect ≈ ${usd(ledger.nextUsd)}${ledger.priceBy === 'kloc' ? ' per defect/kloc' : ''}`
    : `${id}: under two passes, ranked at the opening price`;

/** What a fix queue row says in its figure columns' place while its run is live: its batch's phase, which batch, and
 *  the run's defects worked through across every batch, else that step's count from a service older than that. The batch
 *  is an index, never past the last: a run landing has every batch done. `fixingTextOf` in `src/scourFixQueue.mjs`
 *  formats `queue ls` the same way. */
export const fixingText = (row: FixQueueRow): string => {
  const count = row.defects ?? row.progress;
  const phase = row.phase ?? 'fixing';
  return `${row.spot && phase === 'fixing' ? 'spot-fixing' : phase} ${row.batches ? Math.min(row.done + 1, row.batches) : row.done + 1}/${row.batches ?? '?'}${count ? ` · ${count.done.toLocaleString('en-US')}/${count.of.toLocaleString('en-US')}` : ''}`;
};

const DIGITS = [s.digits1!, s.digits2!, s.digits3!, s.digits4!];

/** The class sizing a list's place column for its widest place number, `count`. */
const placeClassFor = (count: number): string => DIGITS[Math.min(String(Math.max(count, 1)).length, DIGITS.length) - 1]!;

/** The areas a mode's queue numbers, in its order, for the map's numbers. Fix leaves out its live runs, which its list
 *  marks `▸` and numbers none, so the map and the list agree. History numbers none. */
export const queueIdsFor = (mode: QueueMode, queue: readonly string[], fixQueue: readonly FixQueueRow[]): readonly string[] =>
  mode === 'fix' ? fixQueue.filter((r) => !r.running).map((r) => r.area) : mode === 'history' ? [] : queue;

/**
 * Two queues and a history, one shown at a time by the switch in its head: Delve, the areas `scour run` would delve, in
 * its order, each with its lines and defects already known, a rule under the `planned` first ones a live `scour run` has
 * still to delve; Fix, the fix queue (`skulkr scour queue`), its live runs
 * first; and History, the delves and fix runs done, newest first. A row picks its area. Its column heads scroll with its rows, pinned at the top, so the two share one width,
 * and sort the view by their column; with `onOrder` and no sort, dragging a queued row reorders its queue.
 */
export function ScourQueue({ mode, onMode, queue, planned = 0, fixQueue, history = [], ledgers, bumps = NO_BUMPS, picked, onPick, onOrder }: {
  mode: QueueMode; onMode: (mode: QueueMode) => void;
  queue: readonly string[]; planned?: number; fixQueue: readonly FixQueueRow[]; history?: readonly ScourHistoryRow[]; ledgers: readonly ListedLedger[];
  /** The areas `skulkr scour bump` put at each queue's head, each row marked with a bolt. */
  bumps?: QueueBumps;
  picked: string | null; onPick: (id: string) => void;
  /** Sets a queue's order from its head (`skulkr scour bump`); without it, rows don't drag. */
  onOrder?: (head: readonly string[], queue: 'delve' | 'fix') => Promise<void>;
}) {
  const [sorts, setSorts] = useState<Readonly<Record<'delve' | 'fix', QueueSort>>>({ delve: null, fix: null });
  const sortFor = (which: 'delve' | 'fix') => ({ sort: sorts[which], onSort: (sort: QueueSort) => setSorts((was) => ({ ...was, [which]: sort })) });
  const orderFor = (which: 'delve' | 'fix'): OrderQueue | undefined => onOrder && ((head) => onOrder(head, which));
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
        ? <FixList rows={fixQueue} runs={fixRunsOf(ledgers)} bumped={bumps.fix} picked={picked} onPick={onPick} onOrder={orderFor('fix')} {...sortFor('fix')} />
        : <DelveList queue={queue} planned={planned} delving={delving} ledgers={ledgers} bumped={bumps.delve} spotted={bumps.spot ?? []} picked={picked} onPick={onPick} onOrder={orderFor('delve')} {...sortFor('delve')} />}
    </section>
  );
}

/** A delve queue row's classes: picked, and the last planned one, ruled under, when rows follow it. */
export const delveRowClassFor = (i: number, planned: number, count: number, picked: boolean): string =>
  [s.row, picked && s.picked, planned > 0 && i === planned - 1 && planned < count && s.lastPlanned].filter(Boolean).join(' ');

/** The ledgers a live delve holds, which the delve queue leaves out: the Delve list heads them, marked `▸`, as Fix does its
 *  live runs, so an area stays under Delve until its delve ends. */
export const liveDelvesOf = (ledgers: readonly ListedLedger[]): readonly ListedLedger[] =>
  ledgers.filter((l) => l.id === l.area && l.running?.does === 'delve');

/** A live delve's status: the pass under way of its most. */
export const delvingText = (l: ListedLedger): string => `pass ${l.occasions + 1}/${l.running?.max ?? '?'}`;

/** Sort and drag, as each list takes them. */
interface Ordering { sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined }

const DELVE_COLUMNS = [{ id: 'area', label: 'Area' }, { id: 'lines', label: 'Lines', num: true }, { id: 'defects', label: 'Defects', num: true }];

function DelveList({ queue, planned, delving, ledgers, bumped, spotted, picked, onPick, sort, onSort, onOrder }: {
  queue: readonly string[]; planned: number; delving: readonly ListedLedger[]; ledgers: readonly ListedLedger[]; bumped: readonly string[]; spotted: readonly string[]; picked: string | null; onPick: (id: string) => void;
} & Ordering) {
  const drag = useQueueDrag(queue, sort !== null, onOrder, onPick);
  if (queue.length === 0 && delving.length === 0) return <p className={s.empty}>Nothing to delve: every area has stopped or is held.</p>;
  const byArea = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const shown = sortedRows(drag.order, sort, (id, c) => (c === 'area' ? id : c === 'lines' ? byArea.get(id)?.lines : byArea.get(id)?.distinct));
  return (
    <div className={`${s.scroll} ${placeClassFor(queue.length)}`}>
      <QueueHead columns={DELVE_COLUMNS} sort={sort} onSort={onSort} />
      {drag.error && <p className={s.error} role="alert">{drag.error}</p>}
      <ol className={s.list} ref={drag.listRef}>
        {delving.map((l) => (
          <li key={`live:${l.id}`} className={l.id === picked ? `${s.row} ${s.picked}` : s.row}>
            <button type="button" className={`${s.cells} ${s.pick} ${s.live}`} title={`${l.id}: delving now`} onClick={() => onPick(l.id)}>
              <span className={`${s.num} ${s.place}`}>▸</span>
              <span className={s.area}>{l.id}</span>
              <span className={`${s.num} ${s.fixing}`}>{delvingText(l)}</span>
            </button>
          </li>
        ))}
        {shown.map((id) => {
          const ledger = byArea.get(id);
          const i = drag.order.indexOf(id);
          const row = drag.rowFor(id, i, sort ? rowClassFor(id === picked) : delveRowClassFor(i, planned, queue.length, id === picked));
          return (
            <li key={id} {...row.li}>
              <button type="button" className={`${s.cells} ${s.pick}`} title={i < planned ? `${queueTitleOf(id, ledger)}; planned by a live scour run` : queueTitleOf(id, ledger)} onClick={() => onPick(id)} {...row.button}>
                <span className={`${s.num} ${s.place}`}>{i + 1}</span>
                <span className={s.area}>{spotted.includes(id) ? <SpotMark /> : bumped.includes(id) && <BumpMark />}{id}</span>
                <KlocTint lines={ledger?.lines} className={s.num}>{linesText(ledger?.lines)}</KlocTint>
                <span className={s.num}>{ledger ? ledger.distinct : '–'}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const NO_BUMPS: QueueBumps = { delve: [], fix: [] };

/** A bumped row's mark: a bolt before its area, for an area put at the queue's head by hand or by a spot fix. */
function BumpMark() {
  return (
    <span className={s.bumped} title="Bumped to the head of the queue" role="img" aria-label="bumped">
      <Icon name={icon('ui:bolt')} size={11} />
    </span>
  );
}

/** A row a landed spot fix bumped: a radio button, the map's spot-fix mark, before its area; the fix drain resumes its delve. */
function SpotMark() {
  return (
    <span className={s.bumped} title="Bumped by a landed spot fix; the fix drain resumes its delve" role="img" aria-label="bumped by a spot fix">
      <svg viewBox="0 0 20 20" width={11} height={11} aria-hidden="true">
        <circle cx={10} cy={10} r={6.75} fill="none" stroke="currentColor" strokeWidth={1.5} />
        <circle cx={10} cy={10} r={2.5} fill="currentColor" />
      </svg>
    </span>
  );
}

/** Each area's live fix run's number, by area. */
const fixRunsOf = (ledgers: readonly ListedLedger[]): ReadonlyMap<string, number> =>
  new Map(ledgers.flatMap((l) => (l.running?.does === 'fix' && l.running.run != null ? [[l.id, l.running.run] as const] : [])));

const FIX_COLUMNS = [{ id: 'area', label: 'Area' }, { id: 'open', label: 'Open', num: true }, { id: 'batches', label: 'Batches', num: true }];

/** A row's classes, picked or not. */
const rowClassFor = (picked: boolean): string => (picked ? `${s.row} ${s.picked}` : s.row!);

function FixList({ rows, runs, bumped, picked, onPick, sort, onSort, onOrder }: {
  rows: readonly FixQueueRow[]; runs: ReadonlyMap<string, number>; bumped: readonly string[]; picked: string | null; onPick: (id: string) => void;
} & Ordering) {
  const live = rows.filter((r) => r.running);
  const byArea = new Map(rows.map((r) => [r.area, r]));
  const drag = useQueueDrag(useMemo(() => rows.filter((r) => !r.running).map((r) => r.area), [rows]), sort !== null, onOrder, onPick);
  if (rows.length === 0) return <p className={s.empty}>Nothing to fix: add areas with <code>skulkr scour queue add</code>.</p>;
  const shown = sortedRows(drag.order, sort, (id, c) => (c === 'area' ? id : c === 'open' ? byArea.get(id)?.open : byArea.get(id)?.batches));
  return (
    <div className={`${s.scroll} ${placeClassFor(drag.order.length)}`}>
      <QueueHead columns={FIX_COLUMNS} sort={sort} onSort={onSort} />
      {drag.error && <p className={s.error} role="alert">{drag.error}</p>}
      <ol className={s.list} ref={drag.listRef}>
        {live.map((row) => (
          <li key={row.area} className={rowClassFor(row.area === picked)}>
            <button type="button" className={`${s.cells} ${s.pick} ${s.live}`} onClick={() => onPick(row.area)}>
              <span className={`${s.num} ${s.place}`}>▸</span>
              <span className={s.area}>{runs.has(row.area) && <RunTag run={runs.get(row.area)!} lead />}{row.area}</span>
              <span className={`${s.num} ${s.fixing}`}>{fixingText(row)}</span>
            </button>
          </li>
        ))}
        {shown.flatMap((id) => {
          const row = byArea.get(id);
          if (!row) return [];
          const i = drag.order.indexOf(id);
          const d = drag.rowFor(id, i, rowClassFor(id === picked));
          return [(
            <li key={id} {...d.li}>
              <button type="button" className={`${s.cells} ${s.pick}`} onClick={() => onPick(id)} {...d.button}>
                <span className={`${s.num} ${s.place}`}>{i + 1}</span>
                <span className={s.area}>{bumped.includes(id) && <BumpMark />}{id}</span>
                <span className={s.num}>{row.open ?? '–'}</span><span className={s.num}>{row.batches ?? '–'}</span>
              </button>
            </li>
          )];
        })}
      </ol>
    </div>
  );
}
