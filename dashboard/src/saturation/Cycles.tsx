import { useLayoutEffect, useRef } from 'react';
import { whenText } from './HistoryList';
import { usd } from './format';
import type { ScourHistoryRow } from './saturation.types';
import s from './Cycles.module.css';
import { RunTag } from './RunTag';
import { SpotGlyph } from './SpotGlyph';
import { fixResultOf, fixShortOf, fixSpentOf, rowOnArea } from './historyRows';

/** The most rows the table claims room for. */
const MAX_ROWS = 6;

/** One delve-and-fix cycle of an area: its delves (several when one stopped and another went on before any fix), and the
 *  fix run that ended it, null while none has. */
export interface Cycle {
  readonly delves: readonly ScourHistoryRow[];
  readonly fix: ScourHistoryRow | null;
}

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/** `area`'s cycles, oldest first, from History's rows, its set-aside ledgers' delves included, and those of the area
 *  `from` whose passes its ledger carries (`carriedFrom`) up to the split or carry that moved its files into `area`, after
 *  which `from`'s runs are its own: delves gather until a fix run closes them; a fix run with no delve before it is a
 *  cycle of its own. */
export const cyclesOf = (rows: readonly ScourHistoryRow[], area: string, from: string | null = null): Cycle[] => {
  const key = (r: ScourHistoryRow) => r.area ?? r.ledger;
  const moves = from === null ? [] : rows.filter((r) => (r.kind === 'split') && key(r) === from && r.parts?.includes(area)).map(at);
  const until = moves.length ? moves.reduce((a, b) => (a > b ? a : b)) : null;
  const fromMine = (r: ScourHistoryRow) => from !== null && rowOnArea(r, from, key) && (until === null || at(r) <= until);
  const mine = rows.filter((r) => rowOnArea(r, area, key) || fromMine(r)).toSorted((a, b) => at(a).localeCompare(at(b)));
  const cycles: Cycle[] = [];
  let delves: ScourHistoryRow[] = [];
  for (const r of mine) {
    if (r.kind === 'delve') delves.push(r);
    else if (r.kind === 'fix') {
      cycles.push({ delves, fix: r });
      delves = [];
    }
  }
  if (delves.length) cycles.push({ delves, fix: null });
  return cycles;
};

/** Each of `cycles`' labels. A spot fix pauses its area's delve rather than ending a cycle, so cycles are numbered by
 *  their full fix runs, and the stretches a spot fix ends are lettered within the cycle the next full fix ends: `3a`,
 *  `3b`. A cycle no spot fix split keeps a bare number. */
export const cycleLabelsOf = (cycles: readonly Cycle[]): string[] => {
  const labels: string[] = [];
  let n = 1;
  let part: number[] = [];
  const close = () => {
    for (const [k, i] of part.entries()) labels[i] = part.length === 1 ? `${n}` : `${n}${String.fromCharCode(97 + k)}`;
    n++;
    part = [];
  };
  for (const [i, c] of cycles.entries()) {
    part.push(i);
    if (!c.fix?.spot) close();
  }
  if (part.length) close();
  return labels;
};

const sum = (rows: readonly ScourHistoryRow[], f: (r: ScourHistoryRow) => number) => rows.reduce((n, r) => n + f(r), 0);
const passesOf = (r: ScourHistoryRow) => (r.to ?? 0) - (r.from ?? 0) + 1;

/** The area's cycles as a table, set as the yield grid is: each delve's passes, new defects and spend, then its fix run's
 *  outcome and spend (this area's share of a run over several areas); a stretch a spot fix ended is marked as the map marks one, by its label. A cycle with a delve is picked by clicking its row or its number, as the dropdown picks
 *  it; `picked` is marked. */
export function Cycles({ rows, area, from = null, picked = null, onPick }: {
  rows: readonly ScourHistoryRow[]; area: string; from?: string | null; picked?: number | null; onPick?: (i: number | null) => void;
}) {
  const cycles = cyclesOf(rows, area, from);
  // The newest cycles are the last rows: the table opens scrolled to them, and follows a new one in.
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // How many rows it claims room for; past that it takes only the room its row has to spare, and scrolls.
    el.style.setProperty('--rows', String(Math.min(cycles.length, MAX_ROWS)));
    el.scrollTop = el.scrollHeight;
  }, [area, cycles.length]);
  if (cycles.length === 0) return null;
  const now = new Date();
  const options = cycleOptionsOf(cycles, area);
  const labels = cycleLabelsOf(cycles);
  const pick = (i: number) => onPick?.(picked === i ? null : i);
  return (
    <section className={s.box} aria-label="Cycles">
      <div ref={scrollRef} className={s.scroll}>
      <table className={s.grid}>
        <thead>
          <tr>
            <th scope="col" className={s.title}>Cycles</th><th scope="col">Delved</th><th scope="col">Passes</th><th scope="col">New</th><th scope="col">Spent</th>
            <th scope="col">Fixed</th><th scope="col">Run</th><th scope="col">Fixed</th><th scope="col">Spent</th>
          </tr>
        </thead>
        {/* A click anywhere on a row picks it; the row's number is the control a keyboard reaches. */}
        <tbody onClick={(e) => {
          const at = (e.target as HTMLElement).closest('tr')?.dataset.cycle;
          if (at !== undefined && !(e.target as HTMLElement).closest('button')) pick(Number(at));
        }}>
          {cycles.map((c, i) => {
            const last = c.delves.at(-1);
            const live = c.delves.some((d) => d.running) || c.fix?.running;
            const spent = c.fix ? fixSpentOf(c.fix, area) : null;
            const pickable = Boolean(onPick && options[i]?.passes);
            const cls = [live ? s.live : '', pickable ? s.pickable : '', picked === i ? s.picked : ''].filter(Boolean).join(' ') || undefined;
            return (
              <tr key={`${i}-${c.fix?.run ?? ''}`} className={cls} data-cycle={pickable ? i : undefined}>
                <th scope="row">{c.fix?.spot && <span className={s.spot} title="A spot fix ended this stretch: it paused the delve, which went on after it" role="img" aria-label="spot fix"><SpotGlyph /></span>}{pickable
                  ? <button type="button" className={s.pick} aria-pressed={picked === i} aria-label={`Show cycle ${labels[i]}'s defects`} onClick={() => pick(i)}>{labels[i]}</button>
                  : labels[i]}</th>
                <td className={s.when}>{last ? (last.running ? 'now' : whenText(last.ended ?? last.started, now)) : '–'}</td>
                <td>{c.delves.length ? sum(c.delves, passesOf) : '–'}</td>
                <td>{c.delves.length ? sum(c.delves, (d) => d.found ?? 0) : '–'}</td>
                <td>{c.delves.length ? usd(sum(c.delves, (d) => d.usd ?? 0)) : '–'}</td>
                <td className={s.when}>{c.fix ? (c.fix.running ? 'now' : whenText(c.fix.ended ?? c.fix.started, now)) : '–'}</td>
                <td>{c.fix?.run != null ? <RunTag run={c.fix.run} /> : '–'}</td>
                <td title={c.fix ? fixResultOf(c.fix, area) : undefined}>{c.fix ? fixShortOf(c.fix, area) : '–'}</td>
                <td>{spent != null ? usd(spent) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </section>
  );
}

/** A cycle as the detail's dropdown offers it: its label, the ledger its delves read (the area's own, one a fresh delve
 *  has since set aside, or that of the area whose passes it carries), and the passes of that ledger they delved; both null for a cycle that delved nothing. */
export interface CycleOption {
  readonly label: string;
  readonly ledger: string | null;
  readonly passes: readonly [number, number] | null;
}

/** Whether ledger `id` is one of `area`'s own set aside by a split, carry or fresh delve (`<area>.<10 hex>`), rather than
 *  the live ledger of the area whose passes `area` carries. */
export const isSetAsideOf = (id: string, area: string) => id.startsWith(`${area}.`) && /^[0-9a-f]{10}(-\d+)?$/.test(id.slice(area.length + 1));

/** `cycles` of area `area` as dropdown options, each reading the ledger its last delve did. */
export const cycleOptionsOf = (cycles: readonly Cycle[], area: string): CycleOption[] => {
  const labels = cycleLabelsOf(cycles);
  return cycles.map((c, i) => {
    const from = Math.min(...c.delves.map((d) => d.from ?? Infinity));
    const to = Math.max(...c.delves.map((d) => d.to ?? -Infinity));
    const delved = c.delves.length > 0 && Number.isFinite(from) && Number.isFinite(to);
    const ledger = delved ? c.delves.at(-1)!.ledger ?? area : null;
    const what = !delved || ledger === null ? 'no delve' : ledger === area ? `passes ${from}–${to}`
      : isSetAsideOf(ledger, area) ? `passes ${from}–${to}, set-aside ledger` : `passes ${from}–${to} of ${ledger}`;
    return { label: `Cycle ${labels[i]}: ${what}${c.fix ? `, ${c.fix.spot ? 'spot fix' : 'fix run'} ${c.fix.run}` : ''}`, ledger, passes: delved ? [from, to] : null };
  });
};

/** Picks a cycle whose defects the detail's table shows; empty for every cycle. */
export function CyclePicker({ options, value, onChange }: {
  options: readonly CycleOption[]; value: number | null; onChange: (i: number | null) => void;
}) {
  if (options.length < 2) return null;
  return (
    <select className={s.picker} aria-label="Show the defects of one cycle" value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}>
      <option value="">All cycles</option>
      {options.map((o, i) => <option key={o.label} value={i} disabled={!o.passes}>{o.label}</option>)}
    </select>
  );
}
