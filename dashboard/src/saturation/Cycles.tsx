import { whenText } from './HistoryList';
import { usd } from './format';
import type { ScourHistoryRow } from './saturation.types';
import s from './Cycles.module.css';

/** One delve-and-fix cycle of an area: its delves (several when one stopped and another went on before any fix), and the
 *  fix run that ended it, null while none has. */
export interface Cycle {
  readonly delves: readonly ScourHistoryRow[];
  readonly fix: ScourHistoryRow | null;
}

const at = (r: ScourHistoryRow) => r.started ?? r.ended ?? '';

/** `area`'s cycles, oldest first, from History's rows, its set-aside ledgers' delves included: delves gather until a fix run closes them; a fix run with no delve
 *  before it is a cycle of its own. */
export const cyclesOf = (rows: readonly ScourHistoryRow[], area: string): Cycle[] => {
  const mine = rows.filter((r) => (r.area ?? r.ledger) === area).toSorted((a, b) => at(a).localeCompare(at(b)));
  const cycles: Cycle[] = [];
  let delves: ScourHistoryRow[] = [];
  for (const r of mine) {
    if (r.kind === 'delve') delves.push(r);
    else {
      cycles.push({ delves, fix: r });
      delves = [];
    }
  }
  if (delves.length) cycles.push({ delves, fix: null });
  return cycles;
};

const sum = (rows: readonly ScourHistoryRow[], f: (r: ScourHistoryRow) => number) => rows.reduce((n, r) => n + f(r), 0);
const passesOf = (r: ScourHistoryRow) => (r.to ?? 0) - (r.from ?? 0) + 1;

/** The area's cycles as a table: each delve's passes, new defects and spend, then its fix run's fixed of planned and spend. */
export function Cycles({ rows, area }: { rows: readonly ScourHistoryRow[]; area: string }) {
  const cycles = cyclesOf(rows, area);
  if (cycles.length === 0) return null;
  const now = new Date();
  return (
    <section className={s.cycles} aria-label="Cycles">
      <h3 className={s.title}>Cycles</h3>
      <table className={s.table}>
        <thead>
          <tr>
            <th className={s.num}>#</th><th>Delved</th><th className={s.num}>Passes</th><th className={s.num}>New</th><th className={s.num}>Spent</th>
            <th>Fixed</th><th className={s.num}>Run</th><th className={s.num}>Fixed</th><th className={s.num}>Spent</th>
          </tr>
        </thead>
        <tbody>
          {cycles.map((c, i) => {
            const last = c.delves.at(-1);
            const live = c.delves.some((d) => d.running) || c.fix?.running;
            return (
              <tr key={`${i}-${c.fix?.run ?? ''}`} className={live ? s.live : undefined}>
                <td className={s.num}>{i + 1}</td>
                <td>{last ? (last.running ? 'now' : whenText(last.ended ?? last.started, now)) : '–'}</td>
                <td className={s.num}>{c.delves.length ? sum(c.delves, passesOf) : '–'}</td>
                <td className={s.num}>{c.delves.length ? sum(c.delves, (d) => d.found ?? 0) : '–'}</td>
                <td className={s.num}>{c.delves.length ? usd(sum(c.delves, (d) => d.usd)) : '–'}</td>
                <td>{c.fix ? (c.fix.running ? 'now' : whenText(c.fix.ended ?? c.fix.started, now)) : '–'}</td>
                <td className={s.num}>{c.fix?.run ?? '–'}</td>
                <td className={s.num}>{c.fix ? `${c.fix.fixed ?? 0}/${c.fix.defects ?? 0}` : '–'}</td>
                <td className={s.num}>{c.fix ? usd(c.fix.usd) : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** A cycle as the detail's dropdown offers it: its label, and the passes of the area's current ledger it delved, null
 *  for one that delved nothing or delved a ledger a fresh delve has since set aside. */
export interface CycleOption { readonly label: string; readonly passes: readonly [number, number] | null }

/** `cycles` as dropdown options. A delve from pass 1 starts a fresh ledger, so only cycles from the last one on read the
 *  current ledger's passes. */
export const cycleOptionsOf = (cycles: readonly Cycle[]): CycleOption[] => {
  const fresh = cycles.findLastIndex((c) => c.delves.some((d) => d.from === 1));
  return cycles.map((c, i) => {
    const from = Math.min(...c.delves.map((d) => d.from ?? Infinity));
    const to = Math.max(...c.delves.map((d) => d.to ?? -Infinity));
    const delved = c.delves.length > 0 && Number.isFinite(from) && Number.isFinite(to);
    const current = delved && i >= fresh;
    const what = !delved ? 'no delve' : current ? `passes ${from}–${to}` : `passes ${from}–${to}, set-aside ledger`;
    return { label: `Cycle ${i + 1}: ${what}${c.fix ? `, fix run ${c.fix.run}` : ''}`, passes: current ? [from, to] : null };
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
