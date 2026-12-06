import { elapsedReading, type Stamp } from '@dash/audits/liveTime';
import { DefectCallout, useDefectCallout } from './DefectCallout';
import { FixShelf, shelfCountsOf } from './FixShelf';
import { STAT_TONE, shelfToneOf, type Stat } from './LedgerHero';
import { AccountBadge } from './AccountBadge';
import { RunCard, RunClock } from './RunCard';
import { timedLines } from './RunRow';
import { Pulse, lastLineAtOf } from './Pulse';
import type { FixShelf as FixShelfData, HandFixBatch, HandFixes as HandFixesData, SaturationLedger } from './saturation.types';
import s from './HandFixes.module.css';

/** Seconds in their two most significant units, the second left out at zero: `9m05s`, `1h09m`, `2d03h`, `1d`; a
 *  dash for none. */
export const spanText = (seconds: number | null): string => {
  if (seconds === null || !Number.isFinite(seconds)) return '–';
  const t = Math.max(0, Math.round(seconds));
  const parts = [[Math.floor(t / 86_400), 'd'], [Math.floor((t % 86_400) / 3600), 'h'], [Math.floor((t % 3600) / 60), 'm'], [t % 60, 's']] as const;
  const lead = Math.max(0, parts.findIndex(([n]) => n > 0));
  const next = parts[lead + 1];
  return `${parts[lead]![0]}${parts[lead]![1]}${next && next[0] > 0 ? `${String(next[0]).padStart(2, '0')}${next[1]}` : ''}`;
};

/** Seconds as hours and minutes, to the nearest minute, days folded into hours: `9m`, `1h09m`, `49h03m`; a dash for none. */
export const hmText = (seconds: number | null): string => {
  if (seconds === null || !Number.isFinite(seconds)) return '–';
  const m = Math.round(Math.max(0, seconds) / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};

/** Seconds from ISO `from` to `to`, null where either is missing. */
const between = (from: string | null, to: string | null): number | null =>
  (from && to ? (Date.parse(to) - Date.parse(from)) / 1000 : null);

/** The page's now, epoch ms, read from the snapshot's stamp. */
const nowOf = (stamp: Stamp): number => stamp.asOf + (performance.now() - stamp.arrived);

/** A batch's times: fixing from its start to its last fix, landing from there to its merge, and the whole. */
export const timesOf = (b: HandFixBatch) => ({
  fixing: between(b.start, b.fixedAt),
  landing: between(b.fixedAt, b.landedAt),
  total: between(b.start, b.landedAt),
});

/** The card's head for the newest batch: live, its fixes of `per`, minutes so far and phase; landed, its whole time. */
export const headTextOf = (b: HandFixBatch, per: number | null, now: number): string => {
  const count = `${b.fixed.toLocaleString('en-US')}${per ? `/${per}` : ''}`;
  if (b.phase === 'landed') return `batch ${b.n} · ${count} · landed ${spanText(timesOf(b).total)}`;
  const minutes = b.start ? spanText(Math.floor((now - Date.parse(b.start)) / 60_000) * 60) : '–';
  return `batch ${b.n} · ${count} · ${minutes} · ${b.phase}`;
};

/** A batch as a fix shelf of one batch: a tile for each defect fixed, `fixed` once the batch landed and `merging` before,
 *  then a tile for each fix still to make up to `per`, the first `fixing` while the batch fixes. Ids read `<area> <id>`, as the commits name them. */
export const shelfOf = (b: HandFixBatch, per: number | null): FixShelfData => {
  const done = (b.defects ?? []).map((d) => `${d.area} ${d.id}`);
  const open = Array.from({ length: Math.max(0, (per ?? 0) - done.length) }, (_, i) => `to do ${i + 1}`);
  const fixed = (b.defects ?? []).map((d) => [`${d.area} ${d.id}`, { status: 'fixed' as const, run: b.n, spot: true, branch: null, verified: true, sha: d.sha }]);
  const next = b.phase === 'fixing' && open[0] ? [[open[0], { status: 'fixing' as const, run: b.n, spot: true, branch: null }]] : [];
  return {
    batches: [{ n: b.n, defects: [...done, ...open].map((id) => ({ id, size: null, recurrent: false })) }],
    ask: [],
    statuses: Object.fromEntries([...fixed, ...next]),
    lastRun: { n: b.n, started: b.start, finished: b.landedAt },
  };
};

const NO_LANDED: ReadonlySet<number> = new Set();

/** The hero's figures for a live batch, as a fix run's: the batch, its fixes of `per`, the mean time a fix, then a count
 *  for each status the shelf shows. How long it has run is its card's clock. */
export const handStatsOf = (b: HandFixBatch, per: number | null, shelf: FixShelfData): Stat[] => {
  const t = timesOf(b);
  return [
    ['batch', String(b.n), STAT_TONE.light],
    ['fixed', `${b.fixed}${per ? `/${per}` : ''}`],
    ['avg. per fix', spanText(t.fixing !== null && b.fixed > 0 ? t.fixing / b.fixed : null)],
    ...shelfCountsOf(shelf, NO_LANDED).map(([status, k]): Stat => [status, String(k), shelfToneOf(status)]),
  ];
};

/** A batch's commits as a live run's log lines, `<at> <sha> <area> <id> <subject>`. */
export const handLogOf = (b: HandFixBatch): string[] =>
  (b.defects ?? []).map((d) => `${d.at} ${d.sha} ${d.area} ${d.id}${d.subject ? ` ${d.subject}` : ''}`);

/** A spot shelf tile's ledger and defect, its id read `<area> <id>`; null for a tile still to do, or an area whose whole
 *  ledger has not arrived. */
export const tileDefectOf = (ledgers: readonly SaturationLedger[], tile: string | null): { ledger: SaturationLedger; id: string } | null => {
  const [area, id] = tile?.split(' ') ?? [];
  const ledger = ledgers.find((l) => l.id === area);
  return ledger && id ? { ledger, id } : null;
};

/** The areas the newest unlanded batch has fixed in, whose whole ledgers its callouts read. */
export const spotAreasOf = (data: HandFixesData | null | undefined): string[] => {
  const newest = data?.batches.at(-1);
  return !newest || newest.phase === 'landed' ? [] : [...new Set((newest.defects ?? []).map((d) => d.area))].sort();
};

/** A spot fix round's branch, as its card and the Landing panel name it. */
export const spotBranchOf = (b: HandFixBatch): string => `inline-spot-fixes-${b.n}`;

/** The newest batch while it lands, which the Landing panel lists in place of the top row's card; else null. */
export const spotLandingOf = (data: HandFixesData | null | undefined): HandFixBatch | null => {
  const newest = data?.batches.at(-1);
  return newest?.phase === 'landing' ? newest : null;
};

/** A batch's line in the Landing panel: `headTextOf` at the page's now. */
export const spotNowOf = (b: HandFixBatch, stamp: Stamp): string => headTextOf(b, b.size ?? null, nowOf(stamp));

/** An unlanded spot fix round's card, drawn as a live run's (docs/scour.md "Spot fix rounds"): its pill, branch, phase
 *  and clock, its hero figures, its fix shelf of one batch, and its commits. A tile's hover shows its defect's callout,
 *  as a fix run's card does, and a click picks it. */
export function SpotCard({ batch, ledgers, onPickDefect, stamp }: {
  batch: HandFixBatch; ledgers: readonly SaturationLedger[]; onPickDefect: (area: string, id: string) => void; stamp: Stamp;
}) {
  const { hostEvents, traced, setTraced, at } = useDefectCallout<HTMLElement>();
  const per = batch.size ?? null;
  const shelf = shelfOf(batch, per);
  const hovered = tileDefectOf(ledgers, traced);
  const pick = (tile: string) => {
    const d = tileDefectOf(ledgers, tile);
    if (d) onPickDefect(d.ledger.id, d.id);
  };
  return (
    <RunCard
      host={hostEvents} label="Spot fix rounds" pill={batch.phase === 'landing' ? 'land' : 'spot'} title={spotBranchOf(batch)} facts={<>{batch.phase}<AccountBadge account={batch.account} /></>}
      clock={<RunClock word="batch" tip="Since the batch branch was made." reading={elapsedReading(batch.start, null, true, stamp)} />}
      stats={{ label: 'This batch', stats: handStatsOf(batch, per, shelf) }}
      chart={<FixShelf shelf={shelf} landed={NO_LANDED} onPickDefect={pick} traced={traced} onTrace={setTraced} />}
      pulse={batch.start && <Pulse at={lastLineAtOf(handLogOf(batch)) ?? batch.start} stamp={stamp} />}
      log={batch.start ? timedLines(handLogOf(batch)) : []}
    >
      {hovered && <DefectCallout ledger={hovered.ledger} id={hovered.id} at={at} />}
    </RunCard>
  );
}

/** The top row's spot fix round card, first beside the live runs, while the newest batch fixes. Once it lands the
 *  Landing panel lists it (`spotLandingOf`), and once it has landed the left column's pane keeps its times. */
export function HandFixes({ data, ...rest }: {
  data: HandFixesData; ledgers: readonly SaturationLedger[]; onPickDefect: (area: string, id: string) => void; stamp: Stamp;
}) {
  const newest = data.batches.at(-1);
  return newest?.phase === 'fixing' ? <SpotCard batch={newest} {...rest} /> : null;
}

/** The left column's hand-fix pane: the newest batch in its head, then a row for each batch before it, newest first,
 *  with its fixes and its fixing, landing and whole times. */
export function HandFixTimes({ data, stamp }: { data: HandFixesData; stamp: Stamp }) {
  const newest = data.batches.at(-1);
  if (!newest) return null;
  const earlier = data.batches.slice(0, -1).toReversed();
  return (
    <section className={s.pane} aria-label="Spot fix round times">
      <header className={s.head}><h2 className={s.title}>Spot fix rounds</h2><span className={s.live}>{headTextOf(newest, newest.phase === 'landed' ? null : newest.size ?? null, nowOf(stamp))}</span></header>
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr><th className={s.name}>batch</th><th>fixed</th><th>fixing</th><th>landing</th><th>total</th></tr>
          </thead>
          <tbody>
            {earlier.map((b) => {
              const t = timesOf(b);
              return (
                <tr key={b.n}>
                  <td className={s.name}>{b.n}</td>
                  <td>{b.fixed.toLocaleString('en-US')}</td>
                  <td>{hmText(t.fixing)}</td>
                  <td>{hmText(t.landing)}</td>
                  <td>{hmText(t.total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
