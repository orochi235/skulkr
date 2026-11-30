import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { linesText, usd } from './format';
import { HistoryList } from './HistoryList';
import { KlocTint } from './KlocTint';
import type { FixQueueRow, SaturationLedger, ScourHistoryRow } from './saturation.types';
import s from './ScourQueue.module.css';
import { RunTag } from './RunTag';

export type QueueMode = 'delve' | 'fix' | 'history';

const MODES = [{ value: 'delve', label: 'Delve' }, { value: 'fix', label: 'Fix' }, { value: 'history', label: 'History' }] as const satisfies readonly { value: QueueMode; label: string }[];

/** A stored queue mode, when it is one. */
export const readQueueMode = (stored: string): QueueMode | undefined => (stored === 'delve' || stored === 'fix' || stored === 'history' ? stored : undefined);

/** A queued area's row's hover text: its next defect's price where its ledger has one, else that it is ranked at the
 *  project's opening price. */
export const queueTitleOf = (id: string, ledger: SaturationLedger | undefined): string =>
  ledger && ledger.occasions >= 2 && ledger.nextUsd !== null
    ? `${id}: next defect ≈ ${usd(ledger.nextUsd)}${ledger.priceBy === 'kloc' ? ' per defect/kloc' : ''}`
    : `${id}: under two passes, ranked at the opening price`;

/** What a fix queue row says in its figure columns' place while its run is live: its batch's phase, which batch, and
 *  the run's defects worked through across every batch, else that step's count from a service older than that. The batch
 *  is an index, never past the last: a run landing has every batch done. `fixingTextOf` in `src/scourFixQueue.mjs`
 *  formats `queue ls` the same way. */
export const fixingText = (row: FixQueueRow): string => {
  const count = row.defects ?? row.progress;
  return `${row.phase ?? 'fixing'} ${row.batches ? Math.min(row.done + 1, row.batches) : row.done + 1}/${row.batches ?? '?'}${count ? ` · ${count.done.toLocaleString('en-US')}/${count.of.toLocaleString('en-US')}` : ''}`;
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
 * first; and History, the delves and fix runs done, newest first. Read-only; a row picks its area. Its column heads scroll with its rows, pinned at the top, so the two share one width.
 */
export function ScourQueue({ mode, onMode, queue, planned = 0, fixQueue, history = [], ledgers, picked, onPick }: {
  mode: QueueMode; onMode: (mode: QueueMode) => void;
  queue: readonly string[]; planned?: number; fixQueue: readonly FixQueueRow[]; history?: readonly ScourHistoryRow[]; ledgers: readonly SaturationLedger[];
  picked: string | null; onPick: (id: string) => void;
}) {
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
        ? <FixList rows={fixQueue} runs={fixRunsOf(ledgers)} picked={picked} onPick={onPick} />
        : <DelveList queue={queue} planned={planned} delving={delving} ledgers={ledgers} picked={picked} onPick={onPick} />}
    </section>
  );
}

/** A delve queue row's classes: picked, and the last planned one, ruled under, when rows follow it. */
export const delveRowClassFor = (i: number, planned: number, count: number, picked: boolean): string =>
  [s.row, picked && s.picked, planned > 0 && i === planned - 1 && planned < count && s.lastPlanned].filter(Boolean).join(' ');

/** The ledgers a live delve holds, which the delve queue leaves out: the Delve list heads them, marked `▸`, as Fix does its
 *  live runs, so an area stays under Delve until its delve ends. */
export const liveDelvesOf = (ledgers: readonly SaturationLedger[]): readonly SaturationLedger[] =>
  ledgers.filter((l) => l.id === l.area && l.running?.does === 'delve');

/** A live delve's status: the pass under way of its most. */
export const delvingText = (l: SaturationLedger): string => `pass ${l.occasions + 1}/${l.running?.max ?? '?'}`;

function DelveList({ queue, planned, delving, ledgers, picked, onPick }: {
  queue: readonly string[]; planned: number; delving: readonly SaturationLedger[]; ledgers: readonly SaturationLedger[]; picked: string | null; onPick: (id: string) => void;
}) {
  if (queue.length === 0 && delving.length === 0) return <p className={s.empty}>Nothing to delve: every area has stopped or is held.</p>;
  const byArea = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  return (
    <div className={`${s.scroll} ${placeClassFor(queue.length)}`}>
      <div className={`${s.cells} ${s.columns}`} aria-hidden="true">
        <span /><span>Area</span><span className={s.num}>Lines</span><span className={s.num}>Defects</span>
      </div>
      <ol className={s.list}>
        {delving.map((l) => (
          <li key={`live:${l.id}`} className={l.id === picked ? `${s.row} ${s.picked}` : s.row}>
            <button type="button" className={`${s.cells} ${s.pick} ${s.live}`} title={`${l.id}: delving now`} onClick={() => onPick(l.id)}>
              <span className={`${s.num} ${s.place}`}>▸</span>
              <span className={s.area}>{l.id}</span>
              <span className={`${s.num} ${s.fixing}`}>{delvingText(l)}</span>
            </button>
          </li>
        ))}
        {queue.map((id, i) => {
          const ledger = byArea.get(id);
          return (
            <li key={id} className={delveRowClassFor(i, planned, queue.length, id === picked)}>
              <button type="button" className={`${s.cells} ${s.pick}`} title={i < planned ? `${queueTitleOf(id, ledger)}; planned by a live scour run` : queueTitleOf(id, ledger)} onClick={() => onPick(id)}>
                <span className={`${s.num} ${s.place}`}>{i + 1}</span>
                <span className={s.area}>{id}</span>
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

/** Each area's live fix run's number, by area. */
const fixRunsOf = (ledgers: readonly SaturationLedger[]): ReadonlyMap<string, number> =>
  new Map(ledgers.flatMap((l) => (l.running?.does === 'fix' && l.running.run != null ? [[l.id, l.running.run] as const] : [])));

function FixList({ rows, runs, picked, onPick }: { rows: readonly FixQueueRow[]; runs: ReadonlyMap<string, number>; picked: string | null; onPick: (id: string) => void }) {
  if (rows.length === 0) return <p className={s.empty}>Nothing to fix: add areas with <code>skulkr scour queue add</code>.</p>;
  const waiting = rows.filter((r) => !r.running);
  return (
    <div className={`${s.scroll} ${placeClassFor(waiting.length)}`}>
      <div className={`${s.cells} ${s.columns}`} aria-hidden="true">
        <span /><span>Area</span><span className={s.num}>Open</span><span className={s.num}>Batches</span>
      </div>
      <ol className={s.list}>
        {rows.map((row) => (
          <li key={row.area} className={row.area === picked ? `${s.row} ${s.picked}` : s.row}>
            <button type="button" className={`${s.cells} ${s.pick}${row.running ? ` ${s.live}` : ''}`} onClick={() => onPick(row.area)}>
              <span className={`${s.num} ${s.place}`}>{row.running ? '▸' : waiting.indexOf(row) + 1}</span>
              <span className={s.area}>{runs.has(row.area) && <RunTag run={runs.get(row.area)!} lead />}{row.area}</span>
              {row.running
                ? <span className={`${s.num} ${s.fixing}`}>{fixingText(row)}</span>
                : <><span className={s.num}>{row.open ?? '–'}</span><span className={s.num}>{row.batches ?? '–'}</span></>}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
