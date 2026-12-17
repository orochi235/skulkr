import { MotifFrame, motifs } from '@weasel-js/ui';
import { useLayoutEffect, useRef } from 'react';
import { whenText } from './HistoryList';
import { usd } from './format';
import type { DefectState, SaturationDefect, ScourHistoryRow } from './saturation.types';
import s from './Cycles.module.css';
import { RunTag } from './RunTag';
import { SpotGlyph } from './SpotGlyph';
import { fixResultOf, fixShortOf, fixSpentOf, rowOnArea } from './historyRows';

/** The most rows the table claims room for. */
const MAX_ROWS = 6;
/** The title cut into the top border at its start. */
const NOTCH = motifs.notch({ align: 'start' });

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

/** What `area` holds of the runs it inherited from `from`: its own defects and their served states. */
export interface CycleShare {
  readonly defects?: readonly Pick<SaturationDefect, 'id' | 'carried'>[];
  readonly states?: Readonly<Record<string, DefectState>> | null;
}

/** Whether History row `r` is `area`'s own, rather than one of the area whose passes it carries. */
const ownRow = (r: ScourHistoryRow, area: string) => rowOnArea(r, area, (x) => x.area ?? x.ledger);

/** A delve's new defects as `area` counts them: its own row's `found`; an inherited one's, the defects `area` holds
 *  that it first sighted (`carried.firstSeen` in its passes), null where the ledger's defects are not at hand. */
export const newOf = (d: ScourHistoryRow, area: string, share: CycleShare): number | null => {
  if (ownRow(d, area)) return d.found ?? 0;
  if (!share.defects) return null;
  return share.defects.filter((x) => x.carried?.area === (d.area ?? d.ledger) && x.carried.firstSeen != null
    && x.carried.firstSeen >= (d.from ?? 0) && x.carried.firstSeen <= (d.to ?? -1)).length;
};

/** A fix run's outcome and spend as `area` counts them: its own share (`fixShortOf`, `fixSpentOf`); for a run it
 *  inherited, only the defects it holds that the run's word stands on, closed of all, and the run's spend scaled by
 *  their share of the run's defects. Null where the states are not at hand. */
export const fixShareOf = (f: ScourHistoryRow, area: string, share: CycleShare): { short: string; spent: number | null } | null => {
  if (ownRow(f, area)) return { short: fixShortOf(f, area), spent: fixSpentOf(f, area) };
  if (!share.states) return null;
  const held = Object.values(share.states).filter((x) => x.run === f.run);
  const closed = held.filter((x) => x.state === 'closed').length;
  const t = f.tally;
  const runTotal = t ? t.closed + t.landing + t.fixed + t.fixing + t.question + t.open + (t.later ?? 0) : f.defects ?? 0;
  const spent = fixSpentOf(f);
  return { short: `${closed}/${held.length}`, spent: spent != null && runTotal > 0 ? spent * (held.length / runTotal) : null };
};
const passesOf = (r: ScourHistoryRow) => (r.to ?? 0) - (r.from ?? 0) + 1;

/** The area's cycles as a table, newest first, set as the yield grid is: each delve's passes, new defects and spend, then its fix run's
 *  outcome and spend (this area's share of a run over several areas); a stretch a spot fix ended is marked as the map marks one, by its label. A cycle with a delve is picked by clicking its row or its number, as the dropdown picks
 *  it; `picked` is marked. */
export function Cycles({ rows, area, from = null, share = {}, picked = null, onPick }: {
  rows: readonly ScourHistoryRow[]; area: string; from?: string | null; share?: CycleShare; picked?: number | null; onPick?: (i: number | null) => void;
}) {
  const cycles = cyclesOf(rows, area, from);
  // The newest cycles are the first rows: the table opens at them, and goes back to the top as a new one comes in.
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // How many rows it claims room for; past that it takes only the room its row has to spare, and scrolls.
    el.style.setProperty('--rows', String(Math.min(cycles.length, MAX_ROWS)));
    el.scrollTop = 0;
  }, [area, cycles.length]);
  if (cycles.length === 0) return null;
  const now = new Date();
  const options = cycleOptionsOf(cycles, area);
  const labels = cycleLabelsOf(cycles);
  const pick = (i: number) => onPick?.(picked === i ? null : i);
  return (
    // Titled in weasel's notch motif: the title cuts the box's top border rather than heading its first column.
    <MotifFrame motif={NOTCH} title="Cycles" className={s.box}>
      <div ref={scrollRef} className={s.scroll}>
      <table className={s.grid}>
        <thead>
          <tr>
            <th scope="col" aria-label="Cycle" /><th scope="col">Delved</th><th scope="col">Passes</th><th scope="col">New</th><th scope="col">Spent</th>
            <th scope="col">Fixed</th><th scope="col">Run</th><th scope="col">Fixed</th><th scope="col">Spent</th>
          </tr>
        </thead>
        {/* A click anywhere on a row picks it; the row's number is the control a keyboard reaches. */}
        <tbody onClick={(e) => {
          const at = (e.target as HTMLElement).closest('tr')?.dataset.cycle;
          if (at !== undefined && !(e.target as HTMLElement).closest('button')) pick(Number(at));
        }}>
          {/* Newest first; `i` stays the cycle's place oldest first, which its label and a pick go by. */}
          {cycles.map((c, i) => [c, i] as const).toReversed().map(([c, i]) => {
            const last = c.delves.at(-1);
            const live = c.delves.some((d) => d.running) || c.fix?.running;
            const fixed = c.fix ? fixShareOf(c.fix, area, share) : null;
            const news = c.delves.map((d) => newOf(d, area, share));
            const carried = from !== null && [...c.delves, ...(c.fix ? [c.fix] : [])].some((r) => !ownRow(r, area));
            const pickable = Boolean(onPick && options[i]?.passes);
            const cls = [live ? s.live : '', pickable ? s.pickable : '', picked === i ? s.picked : ''].filter(Boolean).join(' ') || undefined;
            return (
              <tr key={`${i}-${c.fix?.run ?? ''}`} className={cls} data-cycle={pickable ? i : undefined}>
                <th scope="row">{c.fix?.spot && <span className={s.spot} title="A spot fix ended this stretch: it paused the delve, which went on after it" role="img" aria-label="spot fix"><SpotGlyph /></span>}{pickable
                  ? <button type="button" className={s.pick} aria-pressed={picked === i} aria-label={`Show cycle ${labels[i]}'s defects`} onClick={() => pick(i)}>{labels[i]}</button>
                  : labels[i]}</th>
                <td className={s.when}>{last ? (last.running ? 'now' : whenText(last.ended ?? last.started, now)) : '–'}</td>
                <td>{c.delves.length ? sum(c.delves, passesOf) : '–'}</td>
                <td title={carried ? `This area's defects first sighted in these passes of ${from}` : undefined}>{c.delves.length ? (news.some((n) => n === null) ? '–' : news.reduce((a: number, n) => a + (n ?? 0), 0)) : '–'}</td>
                <td title={carried ? `What ${from}'s delves spent, over all its files` : undefined}>{c.delves.length ? usd(sum(c.delves, (d) => d.usd ?? 0)) : '–'}</td>
                <td className={s.when}>{c.fix ? (c.fix.running ? 'now' : whenText(c.fix.ended ?? c.fix.started, now)) : '–'}</td>
                <td>{c.fix?.run != null ? <RunTag run={c.fix.run} /> : '–'}</td>
                <td title={c.fix ? (ownRow(c.fix, area) ? fixResultOf(c.fix, area) : `Of this area's defects, those fix run ${c.fix.run} on ${from} closed`) : undefined}>{fixed ? fixed.short : '–'}</td>
                <td title={c.fix && !ownRow(c.fix, area) ? `This area's share of fix run ${c.fix.run}'s spend, by its defects` : undefined}>{fixed?.spent != null ? usd(fixed.spent) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </MotifFrame>
  );
}

/** A cycle as the detail's dropdown offers it: its label, the ledger its delves read (the area's own, one a fresh delve
 *  has since set aside, or that of the area whose passes it carries), and the passes of that ledger they delved; both null for a cycle that delved nothing. */
export interface CycleOption {
  readonly label: string;
  /** The cycle's number as the table's first column shows it, `2a` for a stretch a spot fix ended. */
  readonly cycle: string;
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
    return { cycle: labels[i]!, label: `Cycle ${labels[i]}: ${what}${c.fix ? `, ${c.fix.spot ? 'spot fix' : 'fix run'} ${c.fix.run}` : ''}`, ledger, passes: delved ? [from, to] : null };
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
