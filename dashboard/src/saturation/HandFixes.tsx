import type { Stamp } from '@dash/audits/liveTime';
import { doesClass } from './does';
import { FixShelf, shelfCountsOf } from './FixShelf';
import { STAT_TONE, StatRow, shelfToneOf, type Stat } from './LedgerHero';
import { timedLines } from './ScourNow';
import type { FixShelf as FixShelfData, HandFixBatch, HandFixes as HandFixesData } from './saturation.types';
import n from './ScourNow.module.css';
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
  const fixed = (b.defects ?? []).map((d) => [`${d.area} ${d.id}`, { status: 'fixed' as const, run: b.n, branch: null, verified: true, sha: d.sha }]);
  const next = b.phase === 'fixing' && open[0] ? [[open[0], { status: 'fixing' as const, run: b.n, branch: null }]] : [];
  return {
    batches: [{ n: b.n, defects: [...done, ...open].map((id) => ({ id, size: null, recurrent: false })) }],
    ask: [],
    statuses: Object.fromEntries([...fixed, ...next]),
    lastRun: { n: b.n, started: b.start, finished: b.landedAt },
  };
};

const NO_LANDED: ReadonlySet<number> = new Set();

/** The hero's figures for a batch, as a fix run's: the batch, its fixes of `per`, how long it has run (or took), the
 *  mean time a fix, then a count for each status the shelf shows. */
export const handStatsOf = (b: HandFixBatch, per: number | null, now: number, shelf: FixShelfData, landed: ReadonlySet<number>): Stat[] => {
  const t = timesOf(b);
  const ran = b.phase === 'landed' ? t.total : b.start ? (now - Date.parse(b.start)) / 1000 : null;
  return [
    ['batch', String(b.n), STAT_TONE.light],
    ['fixed', `${b.fixed}${per ? `/${per}` : ''}`],
    [b.phase === 'landed' ? 'took' : 'running', spanText(ran)],
    ['a fix', spanText(t.fixing !== null && b.fixed > 0 ? t.fixing / b.fixed : null)],
    ...(b.phase === 'landed' ? [['landing', spanText(t.landing)] satisfies Stat] : []),
    ...shelfCountsOf(shelf, landed).map(([status, k]): Stat => [status, String(k), shelfToneOf(status)]),
  ];
};

/** A batch's commits as a live run's log lines, `<at> <sha> <area> <id> <subject>`. */
export const handLogOf = (b: HandFixBatch): string[] =>
  (b.defects ?? []).map((d) => `${d.at} ${d.sha} ${d.area} ${d.id}${d.subject ? ` ${d.subject}` : ''}`);

/** The Scour page's hand-fix card, first in the top row beside the live runs and drawn as one (docs/scour.md "Hand
 *  fixes"): the newest batch's pill, branch and phase, its hero figures, its fix shelf of one batch, and its commits. */
export function HandFixes({ data, stamp }: { data: HandFixesData; stamp: Stamp }) {
  const newest = data.batches.at(-1);
  if (!newest) return null;
  const pill = newest.phase === 'landed' ? 'fix' : newest.phase === 'landing' ? 'land' : 'spot';
  const shelf = shelfOf(newest, data.per);
  const landed = newest.phase === 'landed' ? new Set([newest.n]) : NO_LANDED;
  const log = handLogOf(newest);
  return (
    <article className={n.run} aria-label="Hand fixes">
      <header className={n.head}>
        <span className={`${n.does} ${doesClass(pill)}`}>spot</span>
        <span className={n.area}>inline-spot-fixes-{newest.n}</span>
        <span className={s.live}>{newest.phase}</span>
      </header>
      <div className={n.figures}>
        <div className={n.liveBox}><StatRow label="This batch" stats={handStatsOf(newest, data.per, nowOf(stamp), shelf, landed)} /></div>
        <div className={n.chart}><FixShelf shelf={shelf} landed={landed} /></div>
      </div>
      {log.length > 0 && newest.start && <pre className={n.log}>{timedLines(log, newest.start).join('\n')}</pre>}
    </article>
  );
}

/** The left column's hand-fix pane: the newest batch in its head, then a row for each batch before it, newest first,
 *  with its fixes and its fixing, landing and whole times. */
export function HandFixTimes({ data, stamp }: { data: HandFixesData; stamp: Stamp }) {
  const newest = data.batches.at(-1);
  if (!newest) return null;
  const earlier = data.batches.slice(0, -1).toReversed();
  return (
    <section className={s.pane} aria-label="Hand-fix times">
      <header className={s.head}><h2 className={s.title}>Hand fixes</h2><span className={s.live}>{headTextOf(newest, data.per, nowOf(stamp))}</span></header>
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
                  <td>{spanText(t.fixing)}</td>
                  <td>{spanText(t.landing)}</td>
                  <td>{spanText(t.total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
