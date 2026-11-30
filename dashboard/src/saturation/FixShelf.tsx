import { Focusable, Tooltip, TooltipTrigger } from '@weasel-js/ui/components/Tooltip';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { AboutButton } from '@dash/AboutButton';
import type { FixShelf as FixShelfData, FixStage, FixStatus, FixStatusEntry } from './saturation.types';
import { useRef } from 'react';
import { useSharedBreath } from '@dash/audits/breath';
import s from './FixShelf.module.css';

/** A tile is a delve tile stood on end, the same size for every defect: only its color says anything. */
const BOOK_W = 7;
const BOOK_H = 26;
const GAP = 2;
const GROUP_GAP = 14;
/** How far a tile's top and side faces recede, up and to the right, as a delve tile's do. */
const DEPTH = 6;
const LABEL = 13;
/** Room above the tiles for a recurrent defect's dot. */
const DOT = 6;

/** What a defect's tile is colored by: its fix status, its stage while its batch is out (`fixing` where none was
 *  read), `merging` once it is fixed on a verified branch whose run has not landed, `waiting` before any run has
 *  touched it. */
export type ShelfStatus = FixStatus | FixStage | 'waiting' | 'merging';

const NO_RUNS: ReadonlySet<number> = new Set();

/** The one answer to what a defect's tile and chip show, from its shelf entry and the ledger's `landed` fix runs
 *  (`landedRunsOf`); with no `landed` given, a fix waiting to land reads `fixed`. */
export const shelfStatusOf = (entry: FixStatusEntry | undefined, landed: ReadonlySet<number> | null = null): ShelfStatus =>
  !entry ? 'waiting' : entry.status === 'fixing' ? entry.stage ?? 'fixing'
    : landed && entry.status === 'fixed' && entry.verified === true && entry.run !== null && !landed.has(entry.run) ? 'merging'
    : entry.status;

/** The fix runs that landed for a ledger, by number: a fix counts as done only once its run is on `main`. */
export const landedRunsOf = (ledger: { readonly fixLandings?: readonly { readonly run: number }[] }): ReadonlySet<number> =>
  new Set((ledger.fixLandings ?? []).map((f) => f.run));

/** Whether a defect's fix is done with: fixed on a verified branch whose run has landed (`landed`, `landedRunsOf`'s), or
 *  fixed in the registry. A fix waiting to land leaves its defect open. */
export const isFixSettled = (entry: FixStatusEntry | undefined, registry: { readonly status: string } | null, landed: ReadonlySet<number>): boolean =>
  (entry?.status === 'fixed' && entry.branch !== null && entry.verified === true && entry.run !== null && landed.has(entry.run)) || registry?.status === 'fixed';

/** Whether a defect waits on a person's decision rather than a fixer: set aside to ask (design-sized) with no ruling
 *  yet, or answered with a question. */
export const isDefectHeld = (fix: { readonly ask: readonly string[]; readonly statuses: Readonly<Record<string, FixStatusEntry>> } | null | undefined, id: string): boolean =>
  Boolean(fix && ((fix.ask.includes(id) && !fix.statuses[id]?.ruled) || fix.statuses[id]?.status === 'question'));

/** Whether a defect is closed: its fix settled, a verified run (or a ruling) calling it no defect or a duplicate, a
 *  ruling filing it elsewhere, or its registry line past `open`. */
export const isDefectClosed = (entry: FixStatusEntry | undefined, registry: { readonly status: string } | null, landed: ReadonlySet<number>): boolean =>
  isFixSettled(entry, registry, landed)
  || (entry?.verified === true && (entry.status === 'not a defect' || entry.status === 'duplicate'))
  || entry?.status === 'filed'
  || (registry !== null && registry.status !== 'open');

const STAGE: Readonly<Record<FixStage | 'fixing', string>> = {
  fixing: s.fixing!, analyzing: s.analyzing!, writing: s.writing!, written: s.written!, checking: s.checking!, repairing: s.repairing!,
};

const CLASS: Readonly<Record<ShelfStatus, string>> = {
  ...STAGE, waiting: s.waiting!, merging: s.merging!, fixed: s.fixed!, 'not a defect': s.notDefect!, question: s.question!,
  'not fixed': s.notFixed!, duplicate: s.duplicate!, unread: s.unread!, 'flagged': s.flagged!, filed: s.filed!,
};

/** The class that sets a status's tile color as `--tile`, for anything else that wears it. */
export const tileClassOf = (status: ShelfStatus): string => CLASS[status];

const KEY: readonly ShelfStatus[] = ['waiting', 'analyzing', 'writing', 'written', 'checking', 'repairing', 'merging', 'fixed', 'not a defect', 'filed', 'flagged', 'question', 'not fixed', 'duplicate', 'unread'];

/** How many of the shelf's tiles stand at each status, in the key's order, leaving out a status no tile has. */
export const shelfCountsOf = (shelf: FixShelfData, landed: ReadonlySet<number> = NO_RUNS): [ShelfStatus, number][] => {
  const statuses = shelf.batches.flatMap((b) => b.defects.map((d) => shelfStatusOf(shelf.statuses[d.id], landed)));
  return KEY.map((k) => [k, statuses.filter((st) => st === k).length] as [ShelfStatus, number]).filter(([, n]) => n > 0);
};

/** How the shelf orders tiles within a group: as triage batched them, or by status in the key's order. */
export type ShelfOrder = 'batch' | 'status';

/** Whether a batch is done: every defect in it has a fix run's verdict. */
const isBatchDone = (shelf: FixShelfData, defects: FixShelfData['batches'][number]['defects']) =>
  defects.every((d) => { const at = shelf.statuses[d.id]; return at !== undefined && at.status !== 'fixing'; });

/** Each group's tiles laid along the shelf, their x and status, the group's label and its x, and the shelf's width. By
 *  batch: a group per batch still to finish, then every done batch's defects in one group at the end. By status: one
 *  unlabeled group of every tile, in the key's order. */
export const shelfLayoutOf = (shelf: FixShelfData, order: ShelfOrder = 'batch', landed: ReadonlySet<number> = NO_RUNS) => {
  const tiles = (b: FixShelfData['batches'][number]) => b.defects.map((d) => ({ ...d, batch: b.n, status: shelfStatusOf(shelf.statuses[d.id], landed) }));
  const done = shelf.batches.filter((b) => isBatchDone(shelf, b.defects));
  // By status the batches dissolve: one run of every tile, unlabeled.
  const sets = order === 'status' ? [{ key: 'all', label: '', tiles: shelf.batches.flatMap(tiles) }] : [
    ...shelf.batches.filter((b) => !done.includes(b)).map((b) => ({ key: `b${b.n}`, label: `b${b.n}`, tiles: tiles(b) })),
    ...(done.length ? [{ key: 'done', label: 'done', tiles: done.flatMap(tiles) }] : []),
  ];
  let x = 0;
  const groups = sets.map((set) => {
    const start = x;
    const sorted = order === 'status' ? [...set.tiles].sort((a, b) => KEY.indexOf(a.status) - KEY.indexOf(b.status)) : set.tiles;
    const books = sorted.map((t) => {
      const book = { ...t, x, h: BOOK_H };
      x += BOOK_W + GAP;
      return book;
    });
    const end = x - GAP + DEPTH;
    x = end + GROUP_GAP;
    return { key: set.key, label: set.label, books, labelX: (start + end) / 2 };
  });
  return { groups, width: Math.max(0, x - GROUP_GAP) };
};

const ORDERS = [{ value: 'batch', label: 'batch' }, { value: 'status', label: 'status' }] as const satisfies readonly { value: ShelfOrder; label: string }[];

/** The switch between the shelf's orders. */
export function ShelfOrderSwitch({ order, onChange }: { order: ShelfOrder; onChange: (order: ShelfOrder) => void }) {
  return <SegmentedBar aria-label="Order tiles by" size="sm" items={ORDERS} value={order} onChange={(v) => v && onChange(v)} />;
}

/** The defects of a ledger's fix plan as tiles stood on end along a shelf, one group per batch, each colored by its fix status. */
export function FixShelf({ shelf, landed = NO_RUNS, order = 'batch', onPickDefect, traced = null, onTrace }: {
  shelf: FixShelfData; order?: ShelfOrder; onPickDefect?: (id: string) => void;
  /** The ledger's landed fix runs (`landedRunsOf`), so a fix waiting to land reads `merging`. */
  landed?: ReadonlySet<number>;
  /** The defect traced across the page's charts, lit here as the rest fade; `onTrace` hears a hover change it. */
  traced?: string | null; onTrace?: (id: string | null) => void;
}) {
  const { groups, width } = shelfLayoutOf(shelf, order, landed);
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
            const title = `${b.id} · batch ${b.batch} · ${b.status}${run?.verdict ? ` (fix run said ${run.verdict})` : ''}${run?.run ? ` (fix run ${run.run}${run.branch ? `, ${run.branch}` : ''})` : ''}${b.recurrent ? ' · recurrent' : ''}`;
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
        group at the end. The switch orders each group&apos;s tiles by batch or by status. Click a tile to jump to its row.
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
