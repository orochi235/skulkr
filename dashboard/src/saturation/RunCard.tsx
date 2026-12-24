import type { HTMLAttributes, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { Reading } from '@weasel-js/clock';
import { duration } from '@weasel-js/quantity';
import { LiveQuantity } from '@weasel-js/ui/components/LiveQuantity';
import { DoesPill } from './does';
import { StatRow, type Stat } from './LedgerHero';
import s from './RunCard.module.css';

const HELD = duration();

/** A card's clock, for its header's end: `word` and how long, ticking while `reading` runs; with `onClick`, a button. */
export function RunClock({ word, tip, reading, onClick }: { word: string; tip?: string; reading: Reading | null; onClick?: () => void }) {
  const label = <span className={s.clockWord}>{word}</span>;
  const value = <span className={s.clockValue}>{reading ? <LiveQuantity reading={reading} display={HELD} /> : '–'}</span>;
  if (!onClick) return <span className={s.clock} title={tip}>{label} {value}</span>;
  return (
    <span className={`${s.clock} ${s.clickable}`} title={tip} role="button" tabIndex={0} onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}>
      {label} {value}
    </span>
  );
}

/**
 * One card in the Scour page's top row, the frame every kind of run is drawn in so they stay alike: a header of its pill
 * (what it does, in that kind's color), its title (a button with `onTitle`), `marks` (a stage, a pause), muted `facts`,
 * the clock pushed to the corner with `step` (the pass or batch under way and the account it runs under) at its left, `about`, and `below` (lines of their own under the title); then its figures in a box
 * with `chart` beside them, its job lines, its `pulse` (when it last moved), and the newest of its log.
 */
export function RunCard({ label, pill, title, onTitle, marks, facts, step, clock, about, below, stats, chart, jobs, pulse, log, children, host }: {
  label?: string; pill: string; title: ReactNode; onTitle?: (e: MouseEvent | KeyboardEvent) => void; marks?: ReactNode; facts?: ReactNode; step?: ReactNode; clock: ReactNode; about?: ReactNode;
  below?: ReactNode; stats?: { label: string; stats: readonly Stat[] } | null; chart?: ReactNode; jobs?: ReactNode; pulse?: ReactNode; log?: readonly string[];
  /** Drawn last, over the card: a callout. */
  children?: ReactNode;
  host?: HTMLAttributes<HTMLElement>;
}) {
  return (
    <article className={s.run} aria-label={label} {...host}>
      <header className={s.head}>
        <DoesPill does={pill} className={s.does} />
        {onTitle
          ? <span className={`${s.title} ${s.clickable}`} role="button" tabIndex={0} onClick={onTitle} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onTitle(e)}>{title}</span>
          : <span className={s.title}>{title}</span>}
        {marks}
        {facts && <span className={s.facts}>{facts}</span>}
        <span className={s.end}>{step}{clock}</span>
        {about && <span>{about}</span>}
        {below}
      </header>
      {stats && <div className={s.figures}>
        <div className={s.liveBox}><StatRow label={stats.label} stats={stats.stats} /></div>
        {chart && <div className={s.chart}>{chart}</div>}
      </div>}
      {jobs}
      {pulse}
      {log && log.length > 0 && <pre className={s.log}>{log.join('\n')}</pre>}
      {children}
    </article>
  );
}
