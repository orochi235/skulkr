import type { Stamp } from '@dash/audits/liveTime';
import type { HandFixBatch, HandFixes as HandFixesData } from './saturation.types';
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

/** The Scour page's hand-fix card, first in the top row beside the live runs (docs/scour.md "Hand fixes"): the newest batch in its head, then a row for each batch
 *  before it, newest first, with its fixes and its fixing, landing and whole times. */
export function HandFixes({ data, stamp }: { data: HandFixesData; stamp: Stamp }) {
  const newest = data.batches.at(-1);
  if (!newest) return null;
  const earlier = data.batches.slice(0, -1).toReversed();
  return (
    <section className={s.pane} aria-label="Hand fixes">
      <header className={s.head}><h2 className={s.title}>Hand fixes</h2><span className={s.live}>{headTextOf(newest, data.per, nowOf(stamp))}</span></header>
      <div className={s.scroll}>
      {earlier.length > 0 && (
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
      )}
      </div>
    </section>
  );
}
