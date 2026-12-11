import { Focusable, Tooltip, TooltipTrigger } from '@weasel-js/ui/components/Tooltip';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { AboutButton } from '@dash/AboutButton';
import type { FixShelf as FixShelfData, FixStage } from './saturation.types';
import { planIdsOf, stateAt, type DefectStates, type ShelfStatus } from './fixStatus';
import { useRef } from 'react';
import { useSharedBreath } from '@dash/audits/breath';
import { rootFontOf, textWidth } from '@dash/textWidth';
import s from './FixShelf.module.css';

/** A tile is a delve tile stood on end, the same size for every defect: only its color says anything. */
const BOOK_W = 7;
const BOOK_H = 26;
const GAP = 2;
const GROUP_GAP = 14;
/** How far a tile's top and side faces recede, up and to the right, as a delve tile's do. */
const DEPTH = 6;
const LABEL = 13;
/** The labels' size, in the numeric face (`FixShelf.module.css` `.label`). */
const LABEL_PX = 10;
/** Room above the tiles for a recurrent defect's dot. */
const DOT = 6;

const STAGE: Readonly<Record<FixStage | 'fixing', string>> = {
  fixing: s.fixing!, analyzing: s.analyzing!, writing: s.writing!, written: s.written!, checking: s.checking!, repairing: s.repairing!,
};

const CLASS: Readonly<Record<ShelfStatus, string>> = {
  ...STAGE, waiting: s.waiting!, merging: s.merging!, fixed: s.fixed!, 'not a defect': s.notDefect!, stale: s.stale!, question: s.question!,
  'not fixed': s.notFixed!, duplicate: s.duplicate!, unread: s.unread!, 'flagged': s.flagged!, filed: s.filed!, declined: s.declined!, moved: s.moved!,
};

/** The class that sets a status's tile color as `--tile`, for anything else that wears it. */
export const tileClassOf = (status: ShelfStatus): string => CLASS[status];

const KEY: readonly ShelfStatus[] = ['waiting', 'analyzing', 'writing', 'written', 'checking', 'repairing', 'merging', 'fixed', 'not a defect', 'stale', 'filed', 'flagged', 'question', 'not fixed', 'declined', 'duplicate', 'moved', 'unread'];

/** How many of the shelf's tiles (`planIdsOf`'s) stand at each status, in the key's order, leaving out a status no tile has. */
export const shelfCountsOf = (shelf: FixShelfData, states: DefectStates): [ShelfStatus, number][] => {
  const tiles = planIdsOf(shelf).all.map((id) => stateAt(states, id).tile);
  return KEY.map((k) => [k, tiles.filter((st) => st === k).length] as [ShelfStatus, number]).filter(([, n]) => n > 0);
};

/** How the shelf orders tiles within a group: as triage batched them, or by status in the key's order. */
export type ShelfOrder = 'batch' | 'status';

/** Whether a defect has its verdict: touched, and not out in a batch. */
const isDone = (states: DefectStates, id: string) => { const st = stateAt(states, id); return st.tile !== 'waiting' && st.state !== 'fixing'; };

/** Whether a defect needs no more fixing: closed, or fixed on a branch (landing or not). */
const isSettled = (states: DefectStates, id: string) => ['closed', 'fixed', 'landing'].includes(stateAt(states, id).state);

/** Each group's tiles laid along the shelf, their x and status, the group's label and its x, and the shelf's width. By
 *  batch: a group per batch still to finish, then the defects the last run gave a verdict outside the plan and its own
 *  batches (`extra`), then those of done batches a verdict left open (`not fixed`, a question) in an `open` group, then
 *  the rest of every done batch's defects in one group at the end, with those the last run's batches handed it that the
 *  plan has since closed. By status: one unlabeled group of every tile, in the key's order. `batchName`, given,
 *  labels each batch in place of `b<n>` (a guided group's area), its group widened to fit it. */
export const shelfLayoutOf = (shelf: FixShelfData, states: DefectStates, order: ShelfOrder = 'batch', batchName?: string,
  labelWidth: (label: string) => number = (label) => textWidth(label, '', LABEL_PX)) => {
  const tiles = (b: { n: number | null; defects: FixShelfData['batches'][number]['defects'] }) => b.defects.map((d) => ({ ...d, batch: b.n, status: stateAt(states, d.id).tile }));
  const plan = planIdsOf(shelf);
  const loose = (ids: readonly string[]) => ({ n: null, defects: ids.map((id) => ({ id, size: null, recurrent: false })) });
  const extra = loose(plan.extra);
  const ran = loose(plan.ran);
  const done = shelf.batches.filter((b) => b.defects.every((d) => isDone(states, d.id)));
  const verdicted = [...done.flatMap(tiles), ...tiles(ran)];
  // A verdict that left its defect open (`not fixed`, a question) puts it back in line, not among the done.
  const reopened = verdicted.filter((t) => !isSettled(states, t.id));
  const doneTiles = verdicted.filter((t) => isSettled(states, t.id));
  // By status the batches dissolve: one run of every tile, unlabeled.
  const sets = order === 'status' ? [{ key: 'all', label: '', tiles: [...shelf.batches.flatMap(tiles), ...tiles(ran), ...tiles(extra)] }] : [
    ...shelf.batches.filter((b) => !done.includes(b)).map((b) => ({ key: `b${b.n}`, label: batchName ?? `b${b.n}`, tiles: tiles(b) })),
    ...(extra.defects.length ? [{ key: 'extra', label: 'extra', tiles: tiles(extra) }] : []),
    ...(reopened.length ? [{ key: 'open', label: 'open', tiles: reopened }] : []),
    ...(doneTiles.length ? [{ key: 'done', label: 'done', tiles: doneTiles }] : []),
  ];
  let x = 0;
  const groups = sets.map((set) => {
    const sorted = order === 'status' ? [...set.tiles].sort((a, b) => KEY.indexOf(a.status) - KEY.indexOf(b.status)) : set.tiles;
    const run = sorted.length * (BOOK_W + GAP) - GAP + DEPTH;
    const span = Math.max(run, labelWidth(set.label));
    // Tiles and caption share one center: a caption wider than its tiles stands them in its middle.
    const first = x + (span - run) / 2;
    const books = sorted.map((t, i) => ({ ...t, x: first + i * (BOOK_W + GAP), h: BOOK_H }));
    const labelX = x + span / 2;
    x += span + GROUP_GAP;
    return { key: set.key, label: set.label, books, labelX };
  });
  return { groups, width: Math.max(0, x - GROUP_GAP) };
};

const ORDERS = [{ value: 'batch', label: 'batch' }, { value: 'status', label: 'status' }] as const satisfies readonly { value: ShelfOrder; label: string }[];

/** The switch between the shelf's orders. */
export function ShelfOrderSwitch({ order, onChange }: { order: ShelfOrder; onChange: (order: ShelfOrder) => void }) {
  return <SegmentedBar aria-label="Order tiles by" size="sm" items={ORDERS} value={order} onChange={(v) => v && onChange(v)} />;
}

/** The defects of a ledger's fix plan as tiles stood on end along a shelf, one group per batch, each colored by its fix status. */
export function FixShelf({ shelf, states, order = 'batch', batchName, onPickDefect, traced = null, onTrace }: {
  shelf: FixShelfData; order?: ShelfOrder; onPickDefect?: (id: string) => void;
  /** Each batch's label in place of `b<n>`: a guided group member's area name. */
  batchName?: string;
  /** The ledger's defects' served states (`statesOf`), the one answer every view of them reads. */
  states: DefectStates;
  /** The defect traced across the page's charts, lit here as the rest fade; `onTrace` hears a hover change it. */
  traced?: string | null; onTrace?: (id: string | null) => void;
}) {
  const numeric = rootFontOf('--wzl-font-numeric');
  const { groups, width } = shelfLayoutOf(shelf, states, order, batchName, (label) => textWidth(label, numeric, LABEL_PX));
  const base = DOT + DEPTH + BOOK_H;
  const total = groups.reduce((n, g) => n + g.books.length, 0);
  const tracing = traced !== null && groups.some((g) => g.books.some((b) => b.id === traced));
  const svg = useRef<SVGSVGElement>(null);
  useSharedBreath(svg);
  return (
    <svg ref={svg} className={tracing ? `${s.shelf} ${s.tracing}` : s.shelf} viewBox={`0 0 ${width} ${base + LABEL}`} width={width} role="img"
      aria-label={`${total} defects in ${groups.length} fix groups`}>
      <line className={s.board} x1={0} x2={width} y1={base} y2={base} />
      {groups.map((g) => (
        <g key={g.key} className={g.books.some((b) => b.id === traced) ? s.tracedGroup : undefined}>
          {g.books.map((b) => {
            const top = base - b.h;
            const run = shelf.statuses[b.id];
            const title = `${b.id} · ${b.batch === null ? 'outside the plan' : `batch ${b.batch}`} · ${b.status}${run?.verdict ? ` (fix run said ${run.verdict})` : ''}${run?.run ? ` (${run.spot ? 'spot fix round' : 'fix run'} ${run.run}${run.branch ? `, ${run.branch}` : ''})` : ''}${b.recurrent ? ' · recurrent' : ''}`;
            return (
              <g
                key={b.id} data-tile={b.id} className={[s.tile, CLASS[b.status], b.status in STAGE ? s.out : '', b.id === traced ? s.traced : '', onPickDefect ? s.pickable : ''].filter(Boolean).join(' ')}
                onClick={onPickDefect ? () => onPickDefect(b.id) : undefined}
                onPointerEnter={onTrace ? () => onTrace(b.id) : undefined} onPointerLeave={onTrace ? () => onTrace(null) : undefined}
              >
                {!onTrace && <title>{title}</title>}
                <rect className={s.front} x={b.x} y={top} width={BOOK_W} height={b.h} />
                <polygon className={s.top} points={`${b.x},${top} ${b.x + DEPTH},${top - DEPTH} ${b.x + BOOK_W + DEPTH},${top - DEPTH} ${b.x + BOOK_W},${top}`} />
                <polygon className={s.side} points={`${b.x + BOOK_W},${top} ${b.x + BOOK_W + DEPTH},${top - DEPTH} ${b.x + BOOK_W + DEPTH},${base - DEPTH} ${b.x + BOOK_W},${base}`} />
                {b.recurrent && <circle className={s.dot} cx={b.x + DEPTH + BOOK_W / 2} cy={top - DEPTH - 3.5} r={1.8} />}
              </g>
            );
          })}
          <text className={s.label} x={g.labelX} y={base + LABEL - 2}>{g.label}</text>
        </g>
      ))}
      {/* The traced tile's outline, around all three faces and drawn after every tile so its neighbor's faces never
          cover an edge of it. */}
      {groups.flatMap((g) => g.books.filter((b) => b.id === traced)).map((b) => {
        const top = base - b.h;
        return (
          <polygon key="outline" className={s.outline}
            points={`${b.x},${base} ${b.x},${top} ${b.x + DEPTH},${top - DEPTH} ${b.x + BOOK_W + DEPTH},${top - DEPTH} ${b.x + BOOK_W + DEPTH},${base - DEPTH} ${b.x + BOOK_W},${base}`} />
        );
      })}
    </svg>
  );
}

/** What the shelf shows, behind an ⓘ: how to read a tile, and the colors of the statuses. */
export function FixShelfAbout() {
  return (
    <AboutButton label="What the fix shelf shows">
      <p className={s.aboutPara}>
        Each open defect is a tile, grouped by the fix batch triage puts it in, colored by where its fix stands. While
        its batch is out, a tile shows the step it is on: analyzing until the fixer takes it up, writing until its
        commit, written after, then checking (the fixer&apos;s checks and verify), and repairing only where a failing
        test is laid at its commits; a fixer&apos;s commit names its defects in a <code>Defect:</code> trailer. A dot
        above a tile marks a defect most reviews keep finding. A batch whose every defect has a verdict joins the done
        group at the end, but for a defect its verdict left open (not fixed, or a question), which stands in an open
        group before it; the defects a run gave a verdict outside its plan, as a fixer fixing past its batch does,
        stand in an extra group before it. The switch orders each group&apos;s tiles by batch or by status. Click a tile to jump to its row.
      </p>
      <FixShelfKey />
    </AboutButton>
  );
}

/** The key to the shelf's colors: a swatch and the word for each status and stage. */
export function FixShelfKey() {
  return (
    <span className={s.key}>
      {KEY.map((k) => <span key={k}><i className={`${s.swatch} ${CLASS[k]}`} />{k}</span>)}
    </span>
  );
}

/** A swatch in a fix status's shelf color, a tile in miniature. */
export function FixSwatch({ status }: { status: ShelfStatus }) {
  return <i className={`${s.swatch} ${CLASS[status]}`} aria-hidden="true" />;
}

/** A defect's fix status as a swatch in its shelf color and its word; where its fix is on a branch, the word names it
 *  in a tooltip. */
export function FixStatusChip({ status, branch = null }: { status: ShelfStatus; branch?: string | null }) {
  const chip = <span className={s.chip}><FixSwatch status={status} />{status}</span>;
  if (!branch) return chip;
  return (
    <TooltipTrigger>
      <Focusable><span className={s.tipped} role="button" tabIndex={0}>{chip}</span></Focusable>
      <Tooltip placement="top"><code>{branch}</code></Tooltip>
    </TooltipTrigger>
  );
}
