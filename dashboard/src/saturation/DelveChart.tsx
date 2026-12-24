import { useEffect, useRef, useState } from 'react';
import { AboutButton } from '@dash/AboutButton';
import { isUnlanded, originalTileOf, settledAtFor, stateAt, statesOf } from './fixStatus';
import type { SaturationDefect, SaturationLedger } from './saturation.types';
import s from './DelveChart.module.css';
import { useSharedBreath } from '@dash/audits/breath';
import { FixShelfKey, hollowTile, tileColorOf } from './FixShelf';
import { DEPTH, PITCH, TILE_H, TILE_W } from './delveGeometry';
import { StackFold, StackRefold, buttonPropsOf, stackPiecesOf } from './StackFold';
import { Tile } from './DelveTile';

const AXIS = 13;
/** The fewest passes a live delve's axis spans. */
const FRESH = 5;

/** What a pass's finding was: the first sighting of a defect a later pass saw again, the first of one no other pass
 *  has seen, or a defect an earlier pass had already found. */
export type Novelty = 'new' | 'lone' | 'again';

export const noveltyOf = (d: SaturationDefect, pass: number): Novelty =>
  d.firstOccasion === pass ? (d.seenAt.length > 1 ? 'new' : 'lone') : 'again';

const ORDER: Readonly<Record<Novelty, number>> = { again: 0, new: 1, lone: 2 };
const LABEL: Readonly<Record<Novelty, string>> = { new: 'new, seen again since', lone: 'new, not seen again', again: 'seen before' };

/** Each pass's findings, bottom to top: the defects it saw again, then the ones it found first. */
export const stacksOf = (defects: readonly SaturationDefect[], passes: number) =>
  Array.from({ length: passes }, (_, i) => defects.filter((d) => d.seenAt.includes(i + 1))
    .map((d) => ({ defect: d, novelty: noveltyOf(d, i + 1) }))
    .sort((a, b) => ORDER[a.novelty] - ORDER[b.novelty] || Number(a.defect.id.slice(1)) - Number(b.defect.id.slice(1))));

/** The passes the axis spans: a finished ledger's own; a live one's through `last`, the newest pass out; so the chart is
 *  only as wide as what it draws. */
export const spanOf = (done: number, live: boolean, last = done): number => Math.max(2, live ? Math.max(done, last) : done);

/** The ledger's pass that a live delve's cap `max` falls on. The cap counts passes on the area's current code (`own`),
 *  which restarts as the code moves, so a ledger of 43 passes can be on pass 1 of 40. */
export const capPassOf = (ledger: Pick<SaturationLedger, 'occasions' | 'own'>, max: number | null): number =>
  max === null ? Infinity : max + ledger.occasions - Math.floor(ledger.own ?? ledger.occasions);

/** The passes a live delve has out, by number: those its running jobs' keys (`25-claude`) name past the `done` ones. None
 *  between passes, while it folds and judges whether to run another. */
export const passesOutOf = (ledger: SaturationLedger, done: number): number[] =>
  [...new Set((ledger.running?.jobs ?? []).map((j) => Number(/^(\d+)-/.exec(j.key)?.[1] ?? 0)).filter((n) => n > done))].sort((a, b) => a - b);

/** How many findings the jobs of pass `pass`, still out, have written so far, summed over its sources. */
export const foundOutOf = (ledger: SaturationLedger, pass: number): number =>
  (ledger.running?.jobs ?? []).filter((j) => Number(/^(\d+)-/.exec(j.key)?.[1]) === pass).reduce((n, j) => n + (j.found ?? 0), 0);

/** A tile's hover text: which pass, which defect, and for a repeat sighting, the pass that found it first. */
export const tileTitleOf = (d: SaturationDefect, pass: number, novelty: Novelty, from = 1): string =>
  `pass ${pass - from + 1} · ${d.id}, ${LABEL[novelty]}${novelty !== 'again' || d.firstOccasion === null ? '' : d.firstOccasion < from ? ' in an earlier delve' : ` in pass ${d.firstOccasion - from + 1}`} · ${d.claim}`;

/** The last pass a whole-area fix run landed after (`fixLandings`); 0 with none. A pass up to it that found nothing
 *  folds with the crossed-out passes around it. */
export const resetAfterOf = (ledger: Pick<SaturationLedger, 'fixLandings'>): number =>
  Math.max(0, ...(ledger.fixLandings ?? []).map((f) => f.after));

/** A column of the chart: one pass, or a fold of consecutive passes `from` through `to`. */
export type Column = { pass: number; opened: number | null } | { from: number; to: number };

/** The chart's columns over passes `from` to `span`: each run of passes that `folds` is one fold, unless `open` holds its
 *  first pass, when its passes stand each in its own column, `opened` naming that first pass. */
export const columnsOf = (span: number, folds: (pass: number) => boolean, open: ReadonlySet<number>, from = 1): Column[] => {
  const columns: Column[] = [];
  for (let pass = from; pass <= span; pass++) {
    if (!folds(pass)) { columns.push({ pass, opened: null }); continue; }
    let to = pass;
    while (to < span && folds(to + 1)) to++;
    if (open.has(pass)) for (let p = pass; p <= to; p++) columns.push({ pass: p, opened: pass });
    else columns.push({ from: pass, to });
    pass = to;
  }
  return columns;
};

/** `was` with `key` taken out if it held it, else put in. */
const flipped = <T,>(was: ReadonlySet<T>, key: T): ReadonlySet<T> => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next; };

const rangeOf = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);

/** A ledger's passes along the axis, each a stack of tiles, one per defect it reported, by whether it was new, and the
 *  count of defects the ledger is estimated to hold that no pass has found. */
export function DelveChart({ ledger, max = null, live = false, onPickDefect, traced: tracedGiven, onTrace, fold = false, from = 1, byStatus = false }: {
  ledger: SaturationLedger; max?: number | null; live?: boolean;
  /** Called with a tile's defect when it is clicked; without it, tiles only trace on hover. */
  onPickDefect?: (id: string) => void;
  /** The defect traced, and what hears a hover change it, when the page draws its own callout
   *  (`DefectCallout`) in place of its tiles' native tooltips; without them the chart keeps its own. */
  traced?: string | null;
  onTrace?: (id: string | null) => void;
  /** Fold each run of passes whose findings are all resolved into one column a click unfolds, and each tall run of
   *  resolved findings in a pass's stack into one tile. */
  fold?: boolean;
  /** Color each tile by its defect's fix status, as the table's swatches and the callout are, not by whether its sighting
   *  was new: a first sighting in the full color, a repeat dimmed. A ledger with no fix plan has no statuses to show. */
  byStatus?: boolean;
  /** The first pass drawn, numbered 1 on the axis: a live delve's card draws only its own passes. */
  from?: number;
}) {
  const [own, setOwn] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [openRuns, setOpenRuns] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { setOpen(new Set()); setOpenRuns(new Set()); }, [ledger.id]);
  const chart = useRef<SVGSVGElement>(null);
  useSharedBreath(chart);
  const traced = tracedGiven !== undefined ? tracedGiven : own;
  const setTraced = (id: string | null) => (onTrace ?? setOwn)(id);
  const done = ledger.occasions;
  if (done === 0 && from === 1) return null;
  const shown = (pass: number) => pass - from + 1;
  const stacks = stacksOf(ledger.defects, done);
  const states = statesOf(ledger);
  const settledAt = settledAtFor(ledger);
  const held = (d: SaturationDefect) => stateAt(states, d.id).state === 'question';
  const merging = (d: SaturationDefect) => isUnlanded(stateAt(states, d.id));
  const statusClassOf = (d: SaturationDefect, novelty: Novelty) => {
    const { tile } = stateAt(states, d.id);
    const { className, pastel } = tileColorOf(tile, originalTileOf(ledger.fix?.statuses, states, d.id));
    return [className, pastel ? s.pastelled : '', hollowTile(tile) ? s.hollow : '', novelty === 'again' ? s.repeat : ''];
  };
  const noveltyClassOf = (d: SaturationDefect, novelty: Novelty, pass: number) => [
    s[novelty], ledger.passes[pass - 1]?.source === 'codex' ? s.codex : '', merging(d) ? s.merging : '',
    held(d) ? (novelty === 'again' ? s.heldAgain : s.held) : '', d.sightings > HOT ? s.hot : '',
  ];
  const reset = resetAfterOf(ledger);
  // A pass folds only once every finding in it is crossed out: a landed fix folds nothing it left open.
  const folds = (pass: number) => fold && pass <= done && (stacks[pass - 1]!.length > 0 || pass <= reset)
    && stacks[pass - 1]!.every(({ defect }) => settledAt(defect, pass));
  const ghosts = Math.max(0, Math.round(ledger.unseen ?? 0));
  const out = live ? passesOutOf(ledger, done) : [];
  // A delve just under way still draws an axis of `FRESH` passes, up to its cap, rather than a stub.
  const least = from + (live ? Math.max(1, Math.min(FRESH, capPassOf(ledger, max) - from + 1)) : 2) - 1;
  const columns = columnsOf(Math.max(least, spanOf(done, live, out.at(-1))), folds, open, from);
  const folding = columns.some((c) => 'from' in c || c.opened !== null);
  const passes = columns.flatMap((c) => ('pass' in c && c.pass <= done ? [c.pass] : []));
  // A pass out stacks a neutral tile per finding written so far; they take their colors when the pass folds.
  const found = new Map(out.map((pass) => [pass, foundOutOf(ledger, pass)]));
  const piles = new Map(passes.map((pass) => [pass, stackPiecesOf(stacks[pass - 1]!.map(({ defect }) => fold && settledAt(defect, pass)),
    (j) => openRuns.has(`${pass}:${j}`))]));
  const tallest = Math.max(1, ...[...piles.values()].map((p) => p.slots), ...found.values());
  const base = DEPTH + tallest * TILE_H + 2;
  const width = columns.length * PITCH;
  const height = base + AXIS;
  // Folding, each column keeps its own pass or range; else ticks every five along the span.
  const ticks: [at: number, label: string][] = folding ? columns.map((c, k) => [k, 'from' in c ? rangeOf(shown(c.from), shown(c.to)) : `${shown(c.pass)}`])
    : [1, ...Array.from({ length: Math.floor(columns.length / 5) }, (_, i) => (i + 1) * 5)].filter((t) => t <= columns.length).map((t) => [t - 1, `${t}`]);
  const colX = (k: number) => k * PITCH;
  const ground = (x: number, y = base) => `${x},${y} ${x + DEPTH},${y - DEPTH} ${x + TILE_W + DEPTH},${y - DEPTH} ${x + TILE_W},${y}`;
  const toggle = (from: number) => setOpen((was) => flipped(was, from));
  const toggleRun = (key: string) => setOpenRuns((was) => flipped(was, key));
  // Each unfolded run once, by its first pass, with the columns it spans, for the bar that folds it again.
  const opened = [...new Set(columns.flatMap((c) => ('pass' in c && c.opened !== null ? [c.opened] : [])))]
    .map((from) => ({ from, ks: columns.flatMap((c, k) => ('pass' in c && c.opened === from ? [k] : [])) }));
  return (
    <svg ref={chart} className={traced ? `${s.chart} ${s.tracing}` : s.chart} viewBox={`0 0 ${width} ${height}`} width={width} role="img"
      aria-label={`${Math.max(0, done - from + 1)} ${done - from === 0 ? 'pass' : 'passes'}, ${ledger.distinct} defects found, about ${ghosts} not found yet`}>
      <line className={s.base} x1={0} x2={width} y1={base} y2={base} />
      {ticks.map(([k, label]) => <text key={k} className={s.tick} x={colX(k) + TILE_W / 2} y={height - 1}>{label}</text>)}
      {columns.map((c, k) => {
        if (!('from' in c)) return null;
        const n = c.to - c.from + 1;
        const label = `passes ${rangeOf(shown(c.from), shown(c.to))} folded, every finding resolved · click to unfold`;
        return (
          <g key={`fold-${c.from}`} className={s.fold} {...buttonPropsOf(label, () => toggle(c.from))}>
            <title>{label}</title>
            {Array.from({ length: Math.min(3, n) }, (_, i) => <polygon key={i} points={ground(colX(k), base - i * 3)} />)}
          </g>
        );
      })}
      {opened.map(({ from: first, ks }) => {
        const label = `fold passes ${rangeOf(shown(first), shown(first) + ks.length - 1)} again`;
        return (
          <rect key={`open-${first}`} className={s.unfold} x={colX(ks[0]!)} y={base + 1} width={colX(ks.at(-1)!) + TILE_W - colX(ks[0]!)} height={2}
            {...buttonPropsOf(label, () => toggle(first))}>
            <title>{label}</title>
          </rect>
        );
      })}
      {columns.map((c, k) => ('pass' in c && c.pass <= done && !stacks[c.pass - 1]!.length ? (
        <polygon key={`empty-${c.pass}`} className={s.empty} points={ground(colX(k))}>
          <title>{`pass ${shown(c.pass)} · no findings`}</title>
        </polygon>
      ) : null))}
      {columns.map((c, k) => ('pass' in c && out.includes(c.pass) ? (
        <polygon key={`out-${c.pass}`} className={s.pending} points={ground(colX(k))}>
          <title>{`pass ${shown(c.pass)} · under way`}</title>
        </polygon>
      ) : null))}
      {columns.map((c, k) => ('pass' in c && found.get(c.pass) ? Array.from({ length: found.get(c.pass)! }, (_, j) => (
        <Tile key={`${c.pass}-found-${j}`} tile={`${c.pass}:found-${j + 1}`} x={colX(k)} y={base - (j + 1) * TILE_H} className={s.found}
          title={`pass ${shown(c.pass)} · found ${j + 1} of ${found.get(c.pass)}, matched when the pass folds`} onEnter={() => {}} onLeave={() => {}} />
      )) : null))}
      {columns.map((c, k) => ('pass' in c && c.pass <= done ? piles.get(c.pass)!.pieces.map((piece) => {
        const stack = stacks[c.pass - 1]!;
        const y = base - (piece.slot + 1) * TILE_H;
        if ('fold' in piece) {
          const n = piece.fold.to - piece.fold.from + 1;
          return <StackFold key={`${c.pass}-fold-${piece.fold.from}`} x={colX(k)} y={y} onToggle={() => toggleRun(`${c.pass}:${piece.fold.from}`)}
            label={`pass ${shown(c.pass)} · ${n} resolved findings folded · click to unfold`} />;
        }
        if ('opened' in piece) {
          const n = piece.opened.to - piece.opened.from + 1;
          return <StackRefold key={`${c.pass}-open-${piece.opened.from}`} x={colX(k)} top={base - (piece.slot + n) * TILE_H} bottom={base - piece.slot * TILE_H}
            onToggle={() => toggleRun(`${c.pass}:${piece.opened.from}`)} label={`fold pass ${shown(c.pass)}'s ${n} resolved findings again`} />;
        }
        const { defect, novelty } = stack[piece.tile]!;
        return (
          <Tile key={`${c.pass}-${defect.id}`} tile={`${c.pass}:${defect.id}`} x={colX(k)} y={y}
            className={[...(byStatus && ledger.fix ? statusClassOf(defect, novelty) : noveltyClassOf(defect, novelty, c.pass)),
              defect.id === traced ? s.traced : '', settledAt(defect, c.pass) ? s.settled : ''].filter(Boolean).join(' ')}
            title={onTrace ? null : tileTitleOf(defect, c.pass, novelty, from)}
            onEnter={() => setTraced(defect.id)} onLeave={() => setTraced(null)}
            onPick={onPickDefect ? () => onPickDefect(defect.id) : undefined} />
        );
      }) : null))}
    </svg>
  );
}

/** Past this many sightings, every tile of a defect is drawn hot: a delve keeps finding it, so it wants fixing first. */
const HOT = 5;

const NOVELTIES = ['again', 'new', 'lone'] as const;

/** The key to the chart's tiles, and, where the ledger has a Codex pass (`codex`), the hues its tiles take. */
export function DelveKey({ codex = false, held = false }: { codex?: boolean; held?: boolean }) {
  return (
    <span className={s.key}>
      {NOVELTIES.map((n) => <span key={n}><i className={`${s.swatch} ${s[n]}`} />{LABEL[n]}</span>)}
      {held && <span><i className={`${s.swatch} ${s.held}`} />needs a decision</span>}
      <span><i className={`${s.swatch} ${s.hot}`} />found over {HOT} times</span>
      {codex && <span>{NOVELTIES.map((n) => <i key={n} className={`${s.swatch} ${s[n]} ${s.codex}`} />)}codex pass</span>}
    </span>
  );
}

/** What a delve chart shows, behind an ⓘ in its section's title row: how to read it, and its key; in an area's detail
 *  (`picks`), where the ledger has a fix plan, its tiles take its table's fix colors, and the key is to those. */
export function DelveAbout({ ledger, picks = false }: { ledger: SaturationLedger; picks?: boolean }) {
  const byStatus = picks && Boolean(ledger.fix);
  return (
    <AboutButton label="What the delve chart shows">
      <p className={s.aboutPara}>
        Each pass is a stack, one tile per defect it reported: those an earlier pass found at the bottom, then the new ones.
        Hover a tile to trace its defect across every pass{picks ? '; click it to jump to its row' : ''}.{' '}
        {byStatus
          ? "A tile takes the color of its defect's fix status, as its row does: full where the pass found it first, dimmed where an earlier pass had. A resolved defect shows faint."
          : "A defect fixed on a verified branch, or in the registry, shows faint; one waiting on a decision rather than a fixer (a design question, or a fixer's question) takes its own color."}
      </p>
      {byStatus ? <FixShelfKey /> : <DelveKey codex={hasCodexPass(ledger)} held={hasHeldDefect(ledger)} />}
    </AboutButton>
  );
}

/** Whether a ledger has an open defect waiting on a decision, whose tiles the key then explains. */
export const hasHeldDefect = (ledger: SaturationLedger): boolean => {
  const states = statesOf(ledger);
  return ledger.defects.some((d) => stateAt(states, d.id).state === 'question');
};

/** Whether a ledger has a Codex pass, whose tiles the key then explains. */
export const hasCodexPass = (ledger: SaturationLedger): boolean => (ledger.sources.codex ?? 0) > 0;
