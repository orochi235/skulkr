import type { ReactNode } from 'react';
import { relative } from '@weasel-js/quantity';
import { LiveQuantity } from '@weasel-js/ui/components/LiveQuantity';
import { agoReading, type Stamp } from '@dash/audits/liveTime';
import type { ScourLive } from './saturation.types';
import s from './Pulse.module.css';

const AGO = relative();

/** How long since a live run last moved, at the snapshot: `fresh` under two minutes, `quiet` under ten, else `stale`, a
 *  run that may have hung. */
export const freshnessOf = (at: string, stamp: Stamp): 'fresh' | 'quiet' | 'stale' => {
  const ms = stamp.asOf - Date.parse(at);
  return ms < 120_000 ? 'fresh' : ms < 600_000 ? 'quiet' : 'stale';
};

/** The time leading log line `line` (`<ISO> text`), null where it has none. */
const lineAtOf = (line: string | undefined): number | null => {
  const at = line ? Date.parse(line.slice(0, line.indexOf(' '))) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** When a live run last moved: the newest of its `scour.log`'s last line and each job's log (`at`); null before any. */
export const lastMovedOf = (run: Pick<ScourLive, 'log' | 'jobs'>): string | null => {
  const times = [lineAtOf(run.log.at(-1)), ...run.jobs.map((j) => (j.at ? Date.parse(j.at) : null))]
    .filter((t): t is number => t !== null && Number.isFinite(t));
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
};

/** When a timestamped log (`<ISO> text` lines, in any order) last gained a line; null with none. */
export const lastLineAtOf = (log: readonly string[]): string | null => {
  const times = log.map(lineAtOf).filter((t): t is number => t !== null);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
};

/** How long a live card may go without an update before it drops below the rest (Mike, 2026-12-24). */
const SUNK_MS = 30 * 60_000;

/** `cards` with those last updated (`atOf`) over 30 minutes before `asOf` after the rest, the longest quiet last; the rest,
 *  and any with no time, keep their order. */
export const staleLast = <T,>(cards: readonly T[], atOf: (card: T) => string | null, asOf: number): T[] => {
  const quiet = new Map(cards.map((c) => {
    const at = atOf(c);
    const ms = at ? asOf - Date.parse(at) : 0;
    return [c, ms > SUNK_MS ? ms : 0];
  }));
  return [...cards].sort((a, b) => quiet.get(a)! - quiet.get(b)!);
};

/** A live card's pulse: a dot by how long since it moved (`freshnessOf`), "updated … ago", then `end` at the line's end. */
export function Pulse({ at, stamp, end }: { at: string | null; stamp: Stamp; end?: ReactNode }) {
  if (!at) return null;
  const ago = agoReading(at, stamp);
  return (
    <p className={s.pulse}>
      <span className={`${s.dot} ${s[freshnessOf(at, stamp)]}`} aria-hidden />
      {ago && <span>updated <LiveQuantity reading={ago} display={AGO} /></span>}
      {end && <span className={s.end}>{end}</span>}
    </p>
  );
}
