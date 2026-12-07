import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { SaturationLedger, SaturationPass } from './saturation.types';
import s from './GateChart.module.css';

/** A stop gate, read per pass as how far it stands from stopping: its figure over its threshold, oriented so that
 *  under 1 is where that gate stops the delve. */
export interface Gate {
  readonly key: 'unseen' | 'nextNew' | 'price';
  readonly label: string;
  readonly className: string;
  readonly ratioOf: (p: SaturationPass) => number | null;
}

const ratio = (value: number | null, stop: number | null | undefined): number | null =>
  value === null || !stop || !Number.isFinite(value) ? null : value / stop;

/** The gates `l`'s stop rule holds it to: unseen defects per thousand lines (or unseen, where its lines are not known),
 *  the next pass's chance of a new finding, and the next defect's price against today's limit. */
export const gatesOf = (l: SaturationLedger): Gate[] => {
  const stops = l.stops;
  const perKloc = l.lines !== null && stops?.unseenPerKloc != null;
  const gates: Gate[] = [
    perKloc
      ? { key: 'unseen', label: 'unseen/kloc', className: s.unseen!, ratioOf: (p) => ratio(p.unseenPerKloc, stops!.unseenPerKloc) }
      : { key: 'unseen', label: 'unseen', className: s.unseen!, ratioOf: (p) => ratio(p.unseen, 1) },
  ];
  if (stops?.nextNew != null) {
    gates.push({ key: 'nextNew', label: 'next new', className: s.nextNew!, ratioOf: (p) => ratio(p.nextNew, stops.nextNew) });
  }
  gates.push({ key: 'price', label: 'limit/next $', className: s.price!,
    ratioOf: (p) => (p.nextUsd ? l.limit.usd / p.nextUsd : null) });
  return gates;
};

const W = 240;
/** The chart's least height; it grows to fill its box when the row it sits in is taller. */
const MIN_H = 84;
/** The plot starts at the svg's left edge, under the title; the y ticks hang into the box's padding. */
const PAD_L = 0;
const PAD_B = 14;
/** Room over the top gridline, so its tick and a line at the axis's top are not cut. */
const PAD_T = 6;
/** The y axis, log₂ of the ratio: a quarter of the way to stopping at the bottom, 16 times past it at the top. */
const LO = -2;
const HI = 4;
const TICKS = [{ at: -2, text: '¼' }, { at: 0, text: '1' }, { at: 2, text: '4' }, { at: 4, text: '16' }];

/** The first pass a gate has a figure for, where the x axis starts. */
const FIRST = 2;

/** The room between fix lines that landed after the same pass, in px. */
const FIX_GAP = 3;

/** Each landed fix run as a line on a chart whose passes run from `FIRST` to `last`: halfway past the pass it landed
 *  after, held to the axis's start, and spread `FIX_GAP` apart from the others at that spot (`nudge`, in gaps). */
export const fixMarksOf = (landings: readonly { run: number; after: number }[], last: number) => {
  const at = (after: number) => Math.max(FIRST, Math.min(after, last) + 0.5);
  const spots = new Map<number, number[]>();
  for (const f of landings) spots.set(at(f.after), [...(spots.get(at(f.after)) ?? []), f.run]);
  return landings.map((f) => {
    const runs = spots.get(at(f.after))!;
    return { run: f.run, after: f.after, at: at(f.after), nudge: runs.indexOf(f.run) - (runs.length - 1) / 2 };
  });
};

/** A ratio's y in a chart `h` tall. */
const yIn = (h: number) => (r: number) => {
  const v = Math.min(HI, Math.max(LO, Math.log2(Math.max(r, 2 ** LO))));
  return PAD_T + ((HI - v) / (HI - LO)) * (h - PAD_B - PAD_T);
};

/** The height the element at `ref` has to give, measured as it resizes; at least `min`. */
const useFillHeight = (ref: RefObject<HTMLElement | null>, min: number): number => {
  const [h, setH] = useState(min);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setH(Math.max(min, Math.floor(e!.contentRect.height))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, min]);
  return h;
};

/** Each stop gate's figure per pass, over its own threshold on one log axis, so a line under the `stop` rule at 1 is a
 *  gate that would stop the delve there; passes before the rule's first are shaded, and each landed fix run is a
 *  dashed line between the passes it fell between (`fixMarksOf`). Nothing under two passes. */
export function GateChart({ ledger }: { ledger: SaturationLedger }) {
  const fill = useRef<HTMLDivElement>(null);
  const H = useFillHeight(fill, MIN_H);
  const yOf = yIn(H);
  const passes = ledger.passes.filter((p) => p.n >= FIRST);
  if (passes.length < 1) return null;
  const last = Math.max(ledger.passes.at(-1)!.n, FIRST);
  const fixes = fixMarksOf(ledger.fixLandings ?? [], last);
  // A run that landed after the last pass gets room right of it.
  const end = Math.max(last, ...fixes.map((f) => f.at));
  const xOf = (n: number) => PAD_L + ((n - FIRST) / Math.max(1, end - FIRST)) * (W - PAD_L - 4);
  const gates = gatesOf(ledger);
  const minPasses = ledger.stops?.minPasses ?? 0;
  const gatesToStop = ledger.stops?.gates ?? 1;
  return (
    <section className={s.box} aria-label="Stop gates per pass">
      <h3 className={s.title}>Stop gates{gatesToStop > 1 && <span className={s.need}> · {gatesToStop} at once stop it</span>}</h3>
      <div ref={fill} className={s.fill}>
      <svg className={s.chart} viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Each stop gate's figure per pass, over its threshold">
        {minPasses > FIRST && <rect className={s.early} x={PAD_L} y={PAD_T} width={Math.max(0, xOf(Math.min(minPasses, last)) - PAD_L)} height={H - PAD_B - PAD_T}><title>{`No gate stops a delve before pass ${minPasses}`}</title></rect>}
        <rect className={s.stopBand} x={PAD_L} y={yOf(1)} width={W - PAD_L} height={H - PAD_B - yOf(1)} />
        {TICKS.map((t) => (
          <g key={t.at}>
            <line className={t.at === 0 ? s.stop : s.grid} x1={PAD_L} x2={W} y1={yOf(2 ** t.at)} y2={yOf(2 ** t.at)} />
            <text className={s.tick} x={PAD_L - 4} y={yOf(2 ** t.at) + 4}>{t.text}</text>
          </g>
        ))}
        {fixes.map((f) => {
          const x = xOf(f.at) + f.nudge * FIX_GAP;
          return <line key={f.run} className={s.fix} x1={x} x2={x} y1={PAD_T} y2={H - PAD_B}><title>{f.after === 0 ? `Fix run ${f.run} landed before the first pass` : `Fix run ${f.run} landed after pass ${f.after}`}</title></line>;
        })}
        <text className={s.passTick} x={xOf(FIRST)} y={H - 1}>{FIRST}</text>
        <text className={s.passTick} x={xOf(last)} y={H - 1}>{last}</text>
        {gates.map((g) => {
          const points = passes.map((p) => ({ p, r: g.ratioOf(p) })).filter((d): d is { p: SaturationPass; r: number } => d.r !== null);
          return (
            <g key={g.key} className={g.className}>
              <polyline className={s.line} points={points.map(({ p, r }) => `${xOf(p.n)},${yOf(r)}`).join(' ')} />
            </g>
          );
        })}
      </svg>
      </div>
      <span className={s.key}>
        {gates.map((g) => <span key={g.key} className={g.className}><span className={s.swatch} />{g.label}</span>)}
        {fixes.length > 0 && <span className={s.fixKey}>┊ fix landed</span>}
      </span>
    </section>
  );
}
