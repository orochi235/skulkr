import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { Tooltip } from '@weasel-js/ui/components/Tooltip';
import type { CorpusRow, TimelineMode, TimeRange } from './corpus';
import { countAt, isNeutral, OTHER, timelineOf, type TimelineLine } from './timeline';
import s from './TimelineChart.module.css';

/** The plot's height: short, so the bars and the table keep most of the page (user CLAUDE.md: about 400 px at most,
 *  for the whole figure). */
const H = 200;
const MIN_W = 320;
const PAD = { l: 36, r: 10, t: 8, b: 20 } as const;
/** A drag shorter than this, in px, is a click, and picks no range. */
const DRAG_MIN = 4;
const MODES = [{ value: 'found', label: 'Found' }, { value: 'closed', label: 'Closed' }] as const;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** About `most` round y ticks from 0 to past `max`: steps of 1, 2 or 5 times a power of ten. */
export const yTicksOf = (max: number, most = 4): number[] => {
  if (max <= 0) return [0];
  const raw = max / most;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((x) => x >= raw)!;
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
};

/** A time as its x tick reads it: the hour where the span is under three days, else the date. */
const tickText = (at: number, span: number): string => new Date(at).toLocaleString('en-US', span < 3 * DAY
  ? { month: 'short', day: 'numeric', hour: 'numeric' }
  : { month: 'short', day: 'numeric' });

const whenText = (at: number): string => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** A range as the facets' chip reads it. */
export const rangeText = (r: TimeRange): string => `${r.mode === 'found' ? 'Found' : 'Closed'} ${whenText(r.from)} – ${whenText(r.to)}`;

/** The color class of each line: the categorical slots in order for categories, neutral for `OTHER` and uncategorized. */
const colorsOf = (keys: readonly string[]): Map<string, string> => {
  let slot = 0;
  return new Map(keys.map((k) => [k, isNeutral(k) ? (k === OTHER ? s.other! : s.uncategorized!) : s[`c${++slot}`]!]));
};

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(MIN_W);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(MIN_W, Math.floor(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/**
 * Defects over time, cumulative, a line per kind of bug, by when a pass first sighted each or when each closed: the
 * Dredge page's time facet. Dragging across the plot narrows the page to that span, as a log console's timeline does;
 * a double click lets it go. A line's key toggles its category, as its bar does; lines the category facet leaves out
 * stay, faint, for context.
 */
export function Timeline({ rows, keys, mode, onMode, range, onRange, picked, onToggle, what }: {
  /** The rows the page shows but for the time range and the category facet. */
  rows: readonly CorpusRow[];
  keys: readonly string[];
  mode: TimelineMode;
  onMode: (m: TimelineMode) => void;
  range: TimeRange | null;
  onRange: (r: TimeRange | null) => void;
  picked: readonly string[];
  onToggle: (category: string) => void;
  what: ReadonlyMap<string, string>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const W = useWidth(box);
  const tl = useMemo(() => timelineOf(rows, mode, keys), [rows, mode, keys]);
  const colors = useMemo(() => colorsOf(keys), [keys]);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  // The drag as the pointer leaves it, read by the next event before React renders the last.
  const dragging = useRef<{ from: number; to: number } | null>(null);
  const dragTo = (d: { from: number; to: number } | null) => {
    dragging.current = d;
    setDrag(d);
  };

  const onLine = (key: string) => picked.length === 0 || (key === OTHER ? picked.some((c) => !keys.includes(c)) : picked.includes(key));
  const from = tl.from ?? 0;
  const to = tl.to === null || tl.to === from ? from + HOUR : tl.to;
  const max = Math.max(1, ...tl.lines.map((l) => l.steps.at(-1)!.count));
  const yTicks = yTicksOf(max);
  const top = yTicks.at(-1)!;
  const xOf = (at: number) => PAD.l + ((at - from) / (to - from)) * (W - PAD.l - PAD.r);
  const yOf = (n: number) => PAD.t + (1 - n / top) * (H - PAD.t - PAD.b);
  const atOf = (clientX: number) => {
    const left = svg.current?.getBoundingClientRect().left ?? 0;
    const f = (clientX - left - PAD.l) / Math.max(1, W - PAD.l - PAD.r);
    return from + Math.min(1, Math.max(0, f)) * (to - from);
  };
  const path = (l: TimelineLine) => `M${xOf(from)},${yOf(0)}${l.steps.map((p) => `H${xOf(p.at)}V${yOf(p.count)}`).join('')}H${xOf(to)}`;
  const xCount = Math.max(2, Math.floor((W - PAD.l - PAD.r) / 120));
  const xTicks = Array.from({ length: xCount }, (_, i) => from + (i / (xCount - 1)) * (to - from));

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = atOf(e.clientX);
    dragTo({ from: at, to: at });
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const at = atOf(e.clientX);
    setHover(at);
    if (dragging.current) dragTo({ ...dragging.current, to: at });
  };
  const up = () => {
    const d = dragging.current;
    if (d && Math.abs(xOf(d.to) - xOf(d.from)) >= DRAG_MIN) onRange({ mode, from: Math.min(d.from, d.to), to: Math.max(d.from, d.to) });
    dragTo(null);
  };
  const shade = drag ? { from: Math.min(drag.from, drag.to), to: Math.max(drag.from, drag.to) } : range?.mode === mode ? range : null;
  const rect = svg.current?.getBoundingClientRect();
  const hoverLines = hover === null ? [] : tl.lines.map((l) => ({ l, n: countAt(l, hover) })).sort((a, b) => b.n - a.n);

  return (
    <section className={s.box} aria-label="Over time">
      <div className={s.head}>
        <h3 className={s.title}>Over time</h3>
        <SegmentedBar aria-label="Date" size="sm" items={MODES} value={mode} onChange={(v) => v && onMode(v as TimelineMode)} />
        <ul className={s.key} aria-label="Lines">
          {tl.lines.map((l) => (
            <li key={l.key}>
              <button type="button" className={`${s.keyItem} ${colors.get(l.key)} ${onLine(l.key) ? '' : s.faint}`} aria-pressed={picked.includes(l.key)}
                disabled={l.key === OTHER} onClick={() => onToggle(l.key)} title={l.key === OTHER ? 'The categories with fewer defects, together' : what.get(l.key)}>
                <span className={s.swatch} />{l.key} <span className={s.figure}>{l.steps.at(-1)!.count.toLocaleString('en-US')}</span>
              </button>
            </li>
          ))}
        </ul>
        {tl.undated > 0 && (
          <span className={s.note} title={mode === 'found' ? 'Carried from an area not picked, or found outside any pass' : 'Closed without a dated registry line yet, as a ruling not yet landed'}>
            {tl.undated.toLocaleString('en-US')} undated
          </span>
        )}
      </div>
      <div ref={box} className={s.plot}>
        {tl.from === null ? <p className={s.note}>No {mode === 'found' ? 'sightings' : 'closings'} dated in this selection.</p> : (
          <svg ref={svg} className={s.chart} width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
            aria-label={`Defects ${mode === 'found' ? 'found' : 'closed'} over time, cumulative, by category`}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => setHover(null)} onDoubleClick={() => onRange(null)}>
            {yTicks.map((v) => (
              <g key={v}>
                <line className={s.grid} x1={PAD.l} x2={W - PAD.r} y1={yOf(v)} y2={yOf(v)} />
                <text className={s.yTick} x={PAD.l - 4} y={yOf(v) + 4}>{v.toLocaleString('en-US')}</text>
              </g>
            ))}
            {xTicks.map((at, i) => (
              <text key={at} className={s.xTick} x={xOf(at)} y={H - 4} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>{tickText(at, to - from)}</text>
            ))}
            {shade && (
              <>
                <rect className={s.outside} x={PAD.l} y={PAD.t} width={Math.max(0, xOf(shade.from) - PAD.l)} height={H - PAD.t - PAD.b} />
                <rect className={s.outside} x={xOf(shade.to)} y={PAD.t} width={Math.max(0, W - PAD.r - xOf(shade.to))} height={H - PAD.t - PAD.b} />
              </>
            )}
            {tl.lines.toReversed().map((l) => (
              <path key={l.key} className={`${s.line} ${colors.get(l.key)} ${onLine(l.key) ? '' : s.faint}`} d={path(l)} />
            ))}
            {hover !== null && !drag && <line className={s.guide} x1={xOf(hover)} x2={xOf(hover)} y1={PAD.t} y2={H - PAD.b} />}
          </svg>
        )}
        {hover !== null && !drag && rect && hoverLines.length > 0 && (
          <Tooltip open anchorRect={{ x: rect.left + xOf(hover), y: rect.top + PAD.t, width: 0, height: H - PAD.t - PAD.b }} placement="right" offset={10} className={s.callout}>
            <div className={s.when}>{whenText(hover)}</div>
            <table className={s.counts}>
              <tbody>
                {hoverLines.map(({ l, n }) => (
                  <tr key={l.key} className={colors.get(l.key)}><td><span className={s.swatch} /></td><td>{l.key}</td><td className={s.figure}>{n.toLocaleString('en-US')}</td></tr>
                ))}
              </tbody>
            </table>
          </Tooltip>
        )}
      </div>
    </section>
  );
}
