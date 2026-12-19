import { useLayoutEffect, useRef, useState } from 'react';
import { estimate, percent, usd, usdOrDash } from './format';
import { GateCallout } from './GateCallout';
import type { SaturationLedger, SaturationPass } from './saturation.types';
import { NotchBox } from './NotchBox';
import s from './GateChart.module.css';

/** A stop gate, read per pass as how far it stands from stopping: its figure over its threshold, oriented so that
 *  under 1 is where that gate stops the delve. */
export interface Gate {
  readonly key: 'unseen' | 'nextNew' | 'price' | 'yield' | 'found';
  /** Its word in the key, kept short; `tip` says what it plots. */
  readonly label: string;
  readonly tip: string;
  readonly className: string;
  readonly ratioOf: (p: SaturationPass) => number | null;
  /** Its figure at a pass as the callout reads it, and the threshold it is drawn against. */
  readonly figureOf: (p: SaturationPass) => string;
  /** The figure a ratio on the axis stands for, short, for the y ticks while this gate's line is pointed at; empty for
   *  a share past 100%. */
  readonly tickOf: (ratio: number) => string;
  readonly stop: string;
  /** Switched off for the tenant (`skulkr scour gates`): drawn, dotted, though it stops nothing. */
  readonly off: boolean;
}

/** The next yield its line is drawn against where the ledger names none (served before 2026-12-11). */
export const YIELD_WATCH = 1;

/** The found share its line is drawn against where the ledger names none (served before 2026-12-11). */
export const FOUND_WATCH = 0.9;

/** Each chart gate's name in the stop rule's `off`. */
const RULE_NAME: Readonly<Record<Gate['key'], string>> = { unseen: 'unseen', nextNew: 'new', price: 'price', yield: 'yield', found: 'found' };

/** The share of the defects estimated that a pass had found: those found over those found and estimated unseen. */
export const foundShareOf = (p: Pick<SaturationPass, 'distinct' | 'unseen'>): number | null =>
  p.unseen === null || p.distinct + p.unseen <= 0 ? null : p.distinct / (p.distinct + p.unseen);

/** `n` in at most three characters' worth of digits: whole from 10, one place from 1, two significant under it. */
export const short = (n: number): string =>
  n >= 10 ? String(Math.round(n)) : n >= 1 ? String(Number(n.toFixed(1))) : String(Number(n.toPrecision(2))).replace(/^0\./, '.');

const ratio = (value: number | null, stop: number | null | undefined): number | null =>
  value === null || !stop || !Number.isFinite(value) ? null : value / stop;

/** The gates `l`'s stop rule holds it to: unseen defects per thousand lines (or unseen, where its lines are not known),
 *  the next pass's chance of a new finding, the next defect's price against today's limit, next yield, and the found
 *  share; each marked
 *  `off` where the tenant switched it off. */
export const gatesOf = (l: SaturationLedger): Gate[] => {
  const stops = l.stops;
  const yieldAt = stops?.nextYield ?? YIELD_WATCH;
  // Served before next yield was a gate, the ledger names no `off`, and yield was watched only; found share came later.
  const off = [...(stops?.off ?? ['yield']), ...(stops?.foundShare === undefined ? ['found'] : [])];
  return gatesOn(l, stops, yieldAt).map((g) => (off.includes(RULE_NAME[g.key])
    ? { ...g, off: true, label: `${g.label} off`, tip: `Switched off: ${g.tip[0]!.toLowerCase()}${g.tip.slice(1)}` }
    : g));
};

const gatesOn = (l: SaturationLedger, stops: SaturationLedger['stops'], yieldAt: number): Gate[] => {
  const perKloc = l.lines !== null && stops?.unseenPerKloc != null;
  const gates: Gate[] = [
    perKloc
      ? { off: false, key: 'unseen', label: 'unseen', tip: `Unseen defects per thousand lines, over ${stops!.unseenPerKloc}`, className: s.unseen!, ratioOf: (p) => ratio(p.unseenPerKloc, stops!.unseenPerKloc),
        figureOf: (p) => `${estimate(p.unseenPerKloc)}/kloc`, stop: `under ${stops!.unseenPerKloc}/kloc`, tickOf: (r) => short(r * stops!.unseenPerKloc!) }
      : { off: false, key: 'unseen', label: 'unseen', tip: 'Unseen defects, over 1', className: s.unseen!, ratioOf: (p) => ratio(p.unseen, 1),
        figureOf: (p) => estimate(p.unseen), stop: 'under 1', tickOf: (r) => short(r) },
  ];
  if (stops?.nextNew != null) {
    gates.push({ off: false, key: 'nextNew', label: 'new', tip: `Next new, over ${stops.nextNew}`, className: s.nextNew!, ratioOf: (p) => ratio(p.nextNew, stops.nextNew),
      figureOf: (p) => percent(p.nextNew), stop: `under ${percent(stops.nextNew, 0)}`, tickOf: (r) => (r * stops.nextNew! > 1 ? '' : `${short(r * stops.nextNew! * 100)}%`) });
  }
  gates.push({ off: false, key: 'price', label: 'price', tip: 'The per-defect limit over the next defect\'s price', className: s.price!,
    ratioOf: (p) => (p.nextUsd ? l.limit.usd / p.nextUsd : null), figureOf: (p) => usdOrDash(p.nextUsd), stop: `over ${usd(l.limit.usd)}`,
    tickOf: (r) => `$${short(l.limit.usd / r)}` });
  gates.push({ off: false, key: 'yield', label: 'yield', tip: `Next yield, over ${yieldAt}`, className: s.yield!, ratioOf: (p) => ratio(p.nextYield ?? null, yieldAt),
    figureOf: (p) => estimate(p.nextYield ?? null, 2), stop: `under ${yieldAt}`, tickOf: (r) => short(r * yieldAt) });
  // Drawn as the unfound share over its allowance, so it falls under 1 as the found share passes its threshold.
  const foundAt = stops?.foundShare ?? FOUND_WATCH;
  gates.push({ off: false, key: 'found', label: 'found', tip: `Found share, under ${percent(foundAt, 0)}`, className: s.found!,
    ratioOf: (p) => { const f = foundShareOf(p); return f === null ? null : Math.max(1 - f, 1e-6) / (1 - foundAt); },
    figureOf: (p) => percent(foundShareOf(p)), stop: `${percent(foundAt, 0)} or more`,
    tickOf: (r) => (r * (1 - foundAt) > 1 ? '' : `${short((1 - r * (1 - foundAt)) * 100)}%`) });
  return gates;
};

/** The chart's least width and height; it grows to fill its box, which takes the room left in its row. */
const MIN_W = 240;
const MIN_H = 84;
/** The y ticks' margin left of the plot, with the box's padding wide enough for a gate's own figures (`$.064`). */
const PAD_L = 26;
const PAD_B = 14;
/** Room over the top gridline, so its tick and a line at the axis's top are not cut. */
const PAD_T = 6;
/** The y axis, log₂ of the ratio: a quarter of the way to stopping at the bottom, and at least 16 times past it at the
 *  top, or as far as the highest figure drawn (`axisTopOf`). */
const LO = -2;
const LEAST_HI = 4;

/** The axis's top for `ratios`, a whole power of two over the highest: unseen defects per kloc start out hundreds of
 *  times their threshold, and would lie flat along a fixed top. */
export const axisTopOf = (ratios: readonly number[]): number =>
  ratios.reduce((hi, r) => Math.max(hi, Math.ceil(Math.log2(Math.max(r, 1)))), LEAST_HI);

/** The axis's ticks up to `hi`: every fourfold, or every sixteenfold over 1 where those would crowd. */
export const ticksTo = (hi: number): { at: number; text: string }[] => {
  const step = hi > 9 ? 4 : 2;
  const over = Array.from({ length: Math.floor(hi / step) + 1 }, (_, i) => ({ at: i * step, text: short(2 ** (i * step)) }));
  return [{ at: LO, text: '¼' }, ...over];
};

/** The room right of the last pass, in px, with no fix line past it. */
const PAD_R = 4;

/** The first pass a gate has a figure for, where the x axis starts. */
const FIRST = 2;

/** The room between fix lines that landed after the same pass, and between the first and its pass, in px. */
const FIX_GAP = 3;

/** Each landed fix run as a line on a chart whose passes run from `FIRST` to `last`: just past the pass it landed
 *  after, held to the axis, so one after the last pass sits by that pass rather than where no pass is yet, and those at
 *  one spot `FIX_GAP` apart in landing order (`nudge`, in gaps from the pass). */
export const fixMarksOf = (landings: readonly { run: number; after: number }[], last: number) => {
  const at = (after: number) => Math.max(FIRST, Math.min(after, last));
  const spots = new Map<number, number[]>();
  for (const f of landings) spots.set(at(f.after), [...(spots.get(at(f.after)) ?? []), f.run]);
  return landings.map((f) => ({ run: f.run, after: f.after, at: at(f.after), nudge: spots.get(at(f.after))!.indexOf(f.run) + 1 }));
};

/** A ratio's y in a chart `h` tall whose axis tops out at `hi`. */
const yIn = (h: number, hi: number) => (r: number) => {
  const v = Math.min(hi, Math.max(LO, Math.log2(Math.max(r, 2 ** LO))));
  return PAD_T + ((hi - v) / (hi - LO)) * (h - PAD_B - PAD_T);
};

/** The width and height `el` has to give, measured as it resizes; at least `MIN_W` by `MIN_H`. Takes the element itself
 *  rather than a ref, so a chart that drew nothing until the area's second pass is measured once it draws. */
const useFillSize = (el: HTMLElement | null): { w: number; h: number } => {
  const [size, setSize] = useState({ w: MIN_W, h: MIN_H });
  useLayoutEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setSize({
      w: Math.max(MIN_W, Math.floor(e!.contentRect.width)), h: Math.max(MIN_H, Math.floor(e!.contentRect.height)),
    }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return size;
};

/** Each stop gate's figure per pass, over its own threshold on one log axis, so a line under the `stop` rule at 1 is a
 *  gate that would stop the delve there; passes before the rule's first are shaded, and each landed fix run is a
 *  dashed line just past the pass it landed after (`fixMarksOf`). Nothing under two passes. */
export function GateChart({ ledger }: { ledger: SaturationLedger }) {
  const [fill, setFill] = useState<HTMLDivElement | null>(null);
  const { w: W, h: H } = useFillSize(fill);
  const svg = useRef<SVGSVGElement>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  // The gate whose line the pointer or a touch is on: the y ticks read its figures, in its color.
  const [focused, setFocused] = useState<Gate['key'] | null>(null);
  const passes = ledger.passes.filter((p) => p.n >= FIRST);
  if (passes.length < 1) return null;
  const last = Math.max(ledger.passes.at(-1)!.n, FIRST);
  const fixes = fixMarksOf(ledger.fixLandings ?? [], last);
  // Room right of the last pass for the fix lines drawn just past it.
  const padR = Math.max(PAD_R, ...fixes.filter((f) => f.at === last).map((f) => f.nudge * FIX_GAP + 2));
  const xOf = (n: number) => PAD_L + ((n - FIRST) / Math.max(1, last - FIRST)) * (W - PAD_L - padR);
  const gates = gatesOf(ledger);
  const hi = axisTopOf(gates.flatMap((g) => passes.map((p) => g.ratioOf(p) ?? 0)));
  const ticks = ticksTo(hi);
  const yOf = yIn(H, hi);
  // A gate whose figures are the ratios themselves (a threshold of 1) keeps the axis's words, only in its color.
  const pointed = gates.find((g) => g.key === focused) ?? null;
  const ticksBy = pointed && ticks.some((t) => pointed.tickOf(2 ** t.at) !== short(2 ** t.at)) ? pointed : null;
  const minPasses = ledger.stops?.minPasses ?? 0;
  const gatesToStop = Math.min(ledger.stops?.gates ?? 1, gates.filter((g) => !g.off).length);
  // The pass nearest the pointer, as the x axis places passes.
  const passAt = (clientX: number): number | null => {
    const left = svg.current?.getBoundingClientRect().left ?? 0;
    const n = FIRST + ((clientX - left - PAD_L) / Math.max(1, W - PAD_L - padR)) * Math.max(1, last - FIRST);
    return passes.reduce((best, p) => (Math.abs(p.n - n) < Math.abs(best.n - n) ? p : best)).n;
  };
  const shown = hovered === null ? undefined : passes.find((p) => p.n === hovered);
  const box = svg.current?.getBoundingClientRect();
  return (
    <NotchBox title={<>Stop gates{gatesToStop > 1 && <span className={s.need}> · {gatesToStop} at once stop it</span>}</>} className={s.box}>
      <div ref={setFill} className={s.fill}>
      <svg ref={svg} className={s.chart} onPointerMove={(e) => setHovered(passAt(e.clientX))} onPointerLeave={() => setHovered(null)} viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Each stop gate's figure per pass, over its threshold">
        {minPasses > FIRST && <rect className={s.early} x={PAD_L} y={PAD_T} width={Math.max(0, xOf(Math.min(minPasses, last)) - PAD_L)} height={H - PAD_B - PAD_T}><title>{`No gate stops a delve before pass ${minPasses}`}</title></rect>}
        <rect className={s.stopBand} x={PAD_L} y={yOf(1)} width={W - PAD_L} height={H - PAD_B - yOf(1)} />
        {ticks.map((t) => (
          <g key={t.at}>
            <line className={t.at === 0 ? s.stop : s.grid} x1={PAD_L} x2={W} y1={yOf(2 ** t.at)} y2={yOf(2 ** t.at)} />
            {!ticksBy && <text className={pointed ? `${s.tick} ${pointed.className} ${s.tinted}` : s.tick} x={PAD_L - 4} y={yOf(2 ** t.at) + 4}>{t.text}</text>}
          </g>
        ))}
        {ticksBy && (
          <g className={ticksBy.className}>
            {ticks.map((t) => <text key={t.at} className={s.gateTick} x={PAD_L - 4} y={yOf(2 ** t.at) + 4}>{ticksBy.tickOf(2 ** t.at)}</text>)}
          </g>
        )}
        {fixes.map((f) => {
          const x = xOf(f.at) + f.nudge * FIX_GAP;
          return <line key={f.run} className={s.fix} x1={x} x2={x} y1={PAD_T} y2={H - PAD_B}><title>{f.after === 0 ? `Fix run ${f.run} landed before the first pass` : `Fix run ${f.run} landed after pass ${f.after}`}</title></line>;
        })}
        <text className={s.passTick} x={xOf(FIRST)} y={H - 1}>{FIRST}</text>
        <text className={s.passTick} x={xOf(last)} y={H - 1}>{last}</text>
        {gates.map((g) => {
          const points = passes.map((p) => ({ p, r: g.ratioOf(p) })).filter((d): d is { p: SaturationPass; r: number } => d.r !== null);
          const line = points.map(({ p, r }) => `${xOf(p.n)},${yOf(r)}`).join(' ');
          return (
            <g key={g.key} className={g.off ? `${g.className} ${s.off}` : g.className}>
              <polyline className={s.line} points={line} />
              <polyline className={s.hit} points={line} onPointerEnter={() => setFocused(g.key)} onPointerDown={() => setFocused(g.key)} onPointerLeave={() => setFocused(null)} />
            </g>
          );
        })}
        {shown && (
          <g className={s.hover}>
            <line className={s.guide} x1={xOf(shown.n)} x2={xOf(shown.n)} y1={PAD_T} y2={H - PAD_B} />
            {gates.map((g) => {
              const r = g.ratioOf(shown);
              return r === null ? null : <circle key={g.key} className={`${g.className} ${s.dot}`} cx={xOf(shown.n)} cy={yOf(r)} r={2.5} />;
            })}
          </g>
        )}
      </svg>
      {shown && box && <GateCallout pass={shown} gates={gates} anchor={{ x: box.left + xOf(shown.n), y: box.top + PAD_T, width: 0, height: H - PAD_B - PAD_T }} />}
      </div>
      <span className={s.key}>
        {gates.map((g) => <span key={g.key} className={g.off ? `${g.className} ${s.off}` : g.className} title={g.tip}><span className={s.swatch} />{g.label}</span>)}
        {fixes.length > 0 && <span className={s.fixKey}>┊ fix landed</span>}
      </span>
    </NotchBox>
  );
}
