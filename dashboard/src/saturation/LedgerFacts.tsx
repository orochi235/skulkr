import type { ReactNode } from 'react';
import { agoText, estimate, linesText, sourcesText, usd, usdOrDash } from './format';
import { startedText } from '@dash/audits/runData';
import { heroCountsOf } from './fixStatus';
import type { SaturationLedger } from './saturation.types';
import s from './LedgerFacts.module.css';

/** A label, its value, and whether the value is an estimate (set in sky blue, as the hero's are). */
export type Fact = readonly [label: string, value: ReactNode, estimated?: boolean];

/** A ledger's single-valued facts: what the area is and what has run on it, its last flush included. What a next pass
 *  looks like is the hero's. */
export const scopeFactsOf = (ledger: SaturationLedger): readonly Fact[] => [
  ['files', ledger.files],
  ['lines', linesText(ledger.lines)],
  ['last commit', agoText(ledger.lastCommit, Date.now())],
  ['passes', ledger.occasions],
  ['last pass', agoText(ledger.updated, Date.now())],
  ['by', sourcesText(ledger.sources)],
  ['last flush', lastFlushText(ledger.fix?.lastRun ?? null, Date.now())],
];

/** When the area's latest fix run (flush) finished, "running" while it is out, and "never" before any. */
export const lastFlushText = (run: { finished: string | null } | null, now: number): string =>
  !run ? 'never' : run.finished ? startedText(run.finished, now) : 'running';

/** The yield grid: found, closed (the hero's count), left, and what finding and fixing spent, each for the whole area, per
 *  thousand lines (where lines are known), and per pass; the spending also per defect found, or closed by fix runs
 *  (the server's `cost`). */
export const yieldGridOf = (ledger: SaturationLedger) => {
  const passes = ledger.occasions;
  const kloc = ledger.lines !== null;
  const per = (n: number | null) => (n === null || passes === 0 ? null : n / passes);
  const { closed } = heroCountsOf(ledger);
  const cols = ['area', ...(kloc ? ['/ kloc'] : []), '/ pass', '/ defect'];
  const row = (label: string, area: string, perKloc: string, perPass: string, estimated = false, perDefect = '–') =>
    ({ label, estimated, cells: [area, ...(kloc ? [perKloc] : []), perPass, perDefect] });
  const cost = ledger.cost ?? { fixUsd: 0, perFound: null, perClosed: null };
  return {
    cols,
    rows: [
      row('found', String(ledger.distinct), estimate(ledger.defectsPerKloc), estimate(per(ledger.distinct))),
      row('closed', String(closed), kloc ? estimate(closed / (ledger.lines! / 1000)) : '–', '–'),
      row('left', ledger.unseen === null ? '–' : String(Math.round(ledger.unseen)), estimate(ledger.unseenPerKloc), '–', true),
      row('finding', usd(ledger.costUsd), usdOrDash(ledger.usdPerKloc), usdOrDash(per(ledger.costUsd)), false, usdOrDash(cost.perFound)),
      row('fixing', usd(cost.fixUsd), kloc ? usdOrDash(cost.fixUsd / (ledger.lines! / 1000)) : '–', '–', false, usdOrDash(cost.perClosed)),
    ],
  };
};

export function FactList({ title, facts }: { title: string; facts: readonly Fact[] }) {
  return (
    <section className={s.box} aria-label={title}>
      <h3 className={s.title}>{title}</h3>
      <dl className={s.list}>
        {facts.map(([label, value, estimated]) => (
          <div key={label} className={s.row}><dt>{label}</dt><dd className={estimated ? s.estimate : undefined}>{value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function YieldGrid({ ledger }: { ledger: SaturationLedger }) {
  const { cols, rows } = yieldGridOf(ledger);
  return (
    <section className={s.box} aria-label="Yield">
      <table className={s.grid}>
        <thead>
          <tr><th scope="col" className={s.title}>Yield</th>{cols.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.estimated ? s.estimate : undefined}>
              <th scope="row">{r.label}</th>
              {r.cells.map((v, i) => <td key={cols[i]}>{v}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** The facts under a ledger's name: the yield grid beside its single-valued facts. */
export function LedgerFacts({ ledger }: { ledger: SaturationLedger }) {
  return (
    <div className={`${s.facts} ${s.groups}`}>
      <YieldGrid ledger={ledger} />
      <FactList title="Scope & effort" facts={scopeFactsOf(ledger)} />
    </div>
  );
}

/** Whether a ledger's stop rule holds, and why, in a box of its own; its whole text on hover, where `className` clips it. */
export function StopStatus({ ledger, className }: { ledger: SaturationLedger; className?: string | undefined }) {
  const text = ledger.stopped ? `Stopped: ${ledger.stopped}.` : 'Not saturated yet: the stop rule does not hold.';
  return <p className={[s.status, ledger.stopped && s.stopped, className].filter(Boolean).join(' ')} title={text}>{text}</p>;
}
