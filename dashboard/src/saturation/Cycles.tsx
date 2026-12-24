import { Button, DialogTrigger } from 'react-aria-components';
import { Popover, PopoverDialog } from '@weasel-js/ui/components/Popover';
import { useLayoutEffect, useRef } from 'react';
import { whenText } from './HistoryList';
import { usd } from './format';
import type { DefectState, SaturationDefect, ScourHistoryRow } from './saturation.types';
import s from './Cycles.module.css';
import { RunTag } from './RunTag';
import { NotchBox } from './NotchBox';
import { SpotGlyph } from './SpotGlyph';
import { closedOf, fixResultOf, fixSpentOf, rowOnArea } from './historyRows';

/** The most rows the table claims room for. */
const MAX_ROWS = 6;

/** One delve-and-fix cycle of an area: its delves (several when one stopped and another went on before any fix), and the
 *  fix runs after them, oldest first, up to the next delve; none while the cycle still waits on one. */
export interface Cycle {
  readonly delves: readonly ScourHistoryRow[];
  readonly fixes: readonly ScourHistoryRow[];
}

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/** `area`'s cycles, oldest first, from History's rows, its set-aside ledgers' delves included, and those of the area
 *  `from` whose passes its ledger carries (`carriedFrom`) up to the split or carry that moved its files into `area`, after
 *  which `from`'s runs are its own: delves gather until a fix run closes them, and every fix run before the next delve joins
 *  that cycle (Mike, 2026-12-18). Fix runs with no delve before any of them, on an ingested report's defects, are one
 *  cycle together. */
export const cyclesOf = (rows: readonly ScourHistoryRow[], area: string, from: string | null = null): Cycle[] => {
  const key = (r: ScourHistoryRow) => r.area ?? r.ledger;
  const moves = from === null ? [] : rows.filter((r) => (r.kind === 'split') && key(r) === from && r.parts?.includes(area)).map(at);
  const until = moves.length ? moves.reduce((a, b) => (a > b ? a : b)) : null;
  const fromMine = (r: ScourHistoryRow) => from !== null && rowOnArea(r, from, key) && (until === null || at(r) <= until);
  const mine = rows.filter((r) => rowOnArea(r, area, key) || fromMine(r)).toSorted((a, b) => at(a).localeCompare(at(b)));
  const cycles: { delves: ScourHistoryRow[]; fixes: ScourHistoryRow[] }[] = [];
  for (const r of mine) {
    if (r.kind !== 'delve' && r.kind !== 'fix') continue;
    let last = cycles.at(-1);
    if (!last || (r.kind === 'delve' && last.fixes.length)) cycles.push(last = { delves: [], fixes: [] });
    (r.kind === 'delve' ? last.delves : last.fixes).push(r);
  }
  return cycles;
};

/** Whether spot fixes alone ended the cycle's stretch, so its area's delve went on after it. */
const spotOnly = (c: Cycle) => c.fixes.length > 0 && c.fixes.every((f) => f.spot);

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
    if (!spotOnly(c)) close();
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

/** What fix runs came to for an area. */
interface FixShare { readonly closed: number; readonly total: number; readonly spent: number | null }

/** A delve's new defects as `area` counts them: its own row's `found`; an inherited one's, the defects `area` holds
 *  that it first sighted (`carried.firstSeen` in its passes), null where the ledger's defects are not at hand. */
export const newOf = (d: ScourHistoryRow, area: string, share: CycleShare): number | null => {
  if (ownRow(d, area)) return d.found ?? 0;
  if (!share.defects) return null;
  return share.defects.filter((x) => x.carried?.area === (d.area ?? d.ledger) && x.carried.firstSeen != null
    && x.carried.firstSeen >= (d.from ?? 0) && x.carried.firstSeen <= (d.to ?? -1)).length;
};

/** A fix run's closed defects, all it held, and spend as `area` counts them: its own share (`closedOf`, `fixSpentOf`); for a run it
 *  inherited, only the defects it holds that the run's word stands on, closed of all, and the run's spend scaled by
 *  their share of the run's defects. Null where the states are not at hand. */
export const fixShareOf = (f: ScourHistoryRow, area: string, share: CycleShare): FixShare | null => {
  if (ownRow(f, area)) return { ...closedOf(f, area), spent: fixSpentOf(f, area) };
  if (!share.states) return null;
  const held = Object.values(share.states).filter((x) => x.run === f.run);
  const closed = held.filter((x) => x.state === 'closed').length;
  const t = f.tally;
  const runTotal = t ? t.closed + t.landing + t.fixed + t.fixing + t.question + t.open + (t.later ?? 0) : f.defects ?? 0;
  const spent = fixSpentOf(f);
  return { closed, total: held.length, spent: spent != null && runTotal > 0 ? spent * (held.length / runTotal) : null };
};

/** A cycle's fix runs' outcome and spend together as `area` counts them, a defect several of them took counted once, by
 *  the last that did (`retaken`); null where one's is not at hand. */
export const fixesShareOf = (fixes: readonly ScourHistoryRow[], area: string, share: CycleShare): FixShare | null => {
  const each = fixes.map((f) => fixShareOf(f, area, share));
  if (each.length === 0 || each.some((x) => x === null)) return null;
  const sumOf = (f: (x: FixShare) => number) => each.reduce((n, x) => n + f(x!), 0);
  // An inherited run's share is already only the defects whose state stands on it.
  const again = fixes.filter((f) => ownRow(f, area)).flatMap((f) => {
    const retaken = f.byArea?.[area] ? f.byArea[area].retaken : f.retaken;
    return fixes.flatMap((g) => (g !== f && g.run != null && retaken?.[g.run] ? [retaken[g.run]!] : []));
  });
  return {
    closed: sumOf((x) => x.closed) - again.reduce((n, x) => n + x.closed, 0),
    total: sumOf((x) => x.total) - again.reduce((n, x) => n + x.defects, 0),
    spent: each.every((x) => x!.spent === null) ? null : sumOf((x) => x.spent ?? 0),
  };
};

/** When the reviews ran that a cycle's fixes answer where it has no delve: the latest of `reviewed` before its first fix. */
export const reviewedBefore = (c: Cycle, reviewed: readonly string[]): string | null => {
  const first = c.fixes[0] && at(c.fixes[0]);
  const before = first ? reviewed.filter((t) => t <= first) : [];
  return before.length ? before.reduce((a, b) => (a > b ? a : b)) : null;
};
/** The most run tags a cycle's row shows; a row with more shows its newest `KEPT_RUNS` and a count opening them all. */
const MAX_RUNS = 3;
const KEPT_RUNS = 2;

/** A cycle's fix runs as tags, oldest first. Past `MAX_RUNS`, the newest after a `+N` button whose callout lists every
 *  run, newest first: when it ended, what it closed of this area's defects, and what it spent on them. */
function CycleRuns({ fixes, area, share, label, now }: { fixes: readonly ScourHistoryRow[]; area: string; share: CycleShare; label: string; now: Date }) {
  const runs = fixes.filter((f) => f.run != null);
  if (!runs.length) return <>–</>;
  const kept = runs.length > MAX_RUNS ? runs.slice(-KEPT_RUNS) : runs;
  return (
    <span className={s.runs}>
      {kept.length < runs.length && (
        <DialogTrigger>
          <Button className={s.more!} aria-label={`All ${runs.length} fix runs of cycle ${label}`}>+{runs.length - kept.length}</Button>
          <Popover placement="bottom end" offset={6}>
            <PopoverDialog aria-label={`Cycle ${label}'s fix runs`} className={s.callout!}>
              <ul className={s.runList}>
                {runs.toReversed().map((f) => {
                  const own = fixShareOf(f, area, share);
                  return (
                    <li key={f.run}>
                      <RunTag run={f.run!} />
                      <span className={s.when}>{f.running ? 'now' : whenText(f.ended ?? f.started, now)}</span>
                      <span>{own ? `${own.closed}/${own.total} fixed` : '–'}</span>
                      <span>{own?.spent != null ? usd(own.spent) : '–'}</span>
                    </li>
                  );
                })}
              </ul>
            </PopoverDialog>
          </Popover>
        </DialogTrigger>
      )}
      {kept.map((f) => <RunTag key={f.run} run={f.run!} />)}
    </span>
  );
}

const passesOf = (r: ScourHistoryRow) => (r.to ?? 0) - (r.from ?? 0) + 1;

/** The area's cycles as a table, newest first, set as the yield grid is: each delve's passes, new defects and spend, then its fix runs'
 *  outcome and spend together (this area's share of a run over several areas), dated by the last; a cycle with no delve
 *  takes its date from `reviewed`, when the area's passes ran; a stretch a spot fix ended is marked as the map marks one, by its label. A cycle with a delve is picked by clicking its row or its number, as the dropdown picks
 *  it; `picked` is marked. */
export function Cycles({ rows, area, from = null, share = {}, reviewed = [], picked = null, onPick }: {
  rows: readonly ScourHistoryRow[]; area: string; from?: string | null; share?: CycleShare; reviewed?: readonly string[]; picked?: number | null; onPick?: (i: number | null) => void;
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
    <NotchBox title="Cycles" className={s.box}>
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
            const live = c.delves.some((d) => d.running) || c.fixes.some((f) => f.running);
            const fixed = fixesShareOf(c.fixes, area, share);
            const lastFix = c.fixes.at(-1);
            const report = last ? null : reviewedBefore(c, reviewed);
            const news = c.delves.map((d) => newOf(d, area, share));
            const carried = from !== null && [...c.delves, ...c.fixes].some((r) => !ownRow(r, area));
            const pickable = Boolean(onPick && options[i]?.passes);
            const cls = [live ? s.live : '', pickable ? s.pickable : '', picked === i ? s.picked : ''].filter(Boolean).join(' ') || undefined;
            return (
              <tr key={i} className={cls} data-cycle={pickable ? i : undefined}>
                <th scope="row">{spotOnly(c) && <span className={s.spot} title="A spot fix ended this stretch: it paused the delve, which went on after it" role="img" aria-label="spot fix"><SpotGlyph /></span>}{pickable
                  ? <button type="button" className={s.pick} aria-pressed={picked === i} aria-label={`Show cycle ${labels[i]}'s defects`} onClick={() => pick(i)}>{labels[i]}</button>
                  : labels[i]}</th>
                <td className={s.when} title={report ? 'An ingested or inherited review: no delve of its own ran before these fixes' : undefined}>{last ? (last.running ? 'now' : whenText(last.ended ?? last.started, now)) : report ? whenText(report, now) : '–'}</td>
                <td>{c.delves.length ? sum(c.delves, passesOf) : '–'}</td>
                <td title={carried ? `This area's defects first sighted in these passes of ${from}` : undefined}>{c.delves.length ? (news.some((n) => n === null) ? '–' : news.reduce((a: number, n) => a + (n ?? 0), 0)) : '–'}</td>
                <td title={carried ? `What ${from}'s delves spent, over all its files` : undefined}>{c.delves.length ? usd(sum(c.delves, (d) => d.usd ?? 0)) : '–'}</td>
                <td className={s.when}>{lastFix ? (c.fixes.some((f) => f.running) ? 'now' : whenText(lastFix.ended ?? lastFix.started, now)) : '–'}</td>
                <td><CycleRuns fixes={c.fixes} area={area} share={share} label={labels[i]!} now={now} /></td>
                <td title={c.fixes.map((f) => (ownRow(f, area) ? `${c.fixes.length > 1 ? `Run ${f.run}: ` : ''}${fixResultOf(f, area)}` : `Of this area's defects, those fix run ${f.run} on ${from} closed`)).join('\n') || undefined}>{fixed ? `${fixed.closed}/${fixed.total}` : '–'}</td>
                <td title={c.fixes.filter((f) => !ownRow(f, area)).map((f) => `This area's share of fix run ${f.run}'s spend, by its defects`).join('\n') || undefined}>{fixed?.spent != null ? usd(fixed.spent) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </NotchBox>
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
    return { cycle: labels[i]!, label: `Cycle ${labels[i]}: ${what}${c.fixes.map((f) => `, ${f.spot ? 'spot fix' : 'fix run'} ${f.run}`).join('')}`, ledger, passes: delved ? [from, to] : null };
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
