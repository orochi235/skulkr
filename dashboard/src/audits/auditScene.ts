/** The audit map as a scene: a frame per package, a cell per area, kept in step with the map's data. */
import { asNodeId, contrastRatio, createScene, nodeShapesOf, type NodeId, type RectPose, type Scene } from '@weasel-js/core';
import { deepEqual } from '@weasel-js/registry';
import { AUDIT_PAINTER, pipCountOf, pipsPerRowIn, riseOffsetOf, type AuditCellData, type AuditFrameData, type AuditNodeData } from './auditPainter';
import { glyphPathsOf } from './glyph';
import { changedSincePass, heatScaleOf, roundCountOf, labelIn, toneOf, wrapAtDots, type HeatScale } from './areaData';
import { grayOf, heatColorOf, rampAt } from './heat';
import type { MapCell, MapFrame } from './mapLayout';
import type { AuditPhase } from './phases';
import type { AuditArea } from './skulkrMap.types';
import { breathSpecFor } from './breathLayer';

/** The colors the map paints in, read off the page's theme. */
export interface AuditPalette {
  readonly panel: string;
  /** A nested frame's title band. */
  readonly band: string;
  readonly ink: string;
  readonly inkInverse: string;
  readonly uncharted: string;
  readonly hatch: string;
  readonly depth: readonly [string, string, string, string, string];
  readonly settled: string;
  readonly live: string;
  /** The flash on the areas a round's recut made or split. */
  readonly recut: string;
  /** The outline a live area's cell wears, by the phase it is in. */
  readonly phase: Readonly<Record<AuditPhase, string>>;
  /** The theme's faces, for labels and for numbers. */
  readonly font: { readonly ui: string; readonly numeric: string };
}

/** The map, and over it the copies of its live cells that breathe (`breathLayer.ts`). */
export type AuditLayer = 'map' | 'breath';
export type AuditScene = Scene<AuditNodeData, AuditLayer, RectPose>;

/** An empty map, its painter registered with it. */
export function createAuditScene(): AuditScene {
  const scene = createScene<AuditNodeData, AuditLayer, RectPose>({ systemLayers: [{ id: 'map' }, { id: 'breath' }] });
  nodeShapesOf(scene).register(AUDIT_PAINTER);
  return scene;
}

/** A frame's node id; an area's is its own id. */
export const frameIdOf = (name: string): NodeId => asNodeId(`package:${name}`);

/**
 * One node of the map, posed in its parent's frame: a frame holding the frames and cells inside it, or an area's cell.
 * A frame is a mark that holds children rather than a group, because a press on a group's child selects the group
 * until it is entered, and a click here has to land on the area.
 */
export interface AuditNodeSpec {
  readonly id: NodeId;
  readonly parent: NodeId | null;
  /** The map's own layer when absent. */
  readonly layer?: AuditLayer;
  readonly pickable: boolean;
  readonly pose: RectPose;
  readonly data: AuditNodeData;
}

type Box = { x: number; y: number; width: number; height: number };

/** `b` in the frame of `parent`'s box, or as it is at the top. */
const poseIn = (b: Box, parent: Box | undefined): RectPose =>
  ({ x: b.x - (parent?.x ?? 0), y: b.y - (parent?.y ?? 0), width: b.width, height: b.height });

/** A frame's title size: a top-level package's, and a smaller one inside it. */
const titleSizeOf = (depth: number) => (depth === 0 ? 12.5 : 11);

function frameTitle(f: MapFrame, font: string): string | undefined {
  if (!f.titled) return undefined;
  const own = f.parent ? labelIn(f.name, f.parent) : f.name.toUpperCase();
  const full = `${own} · ${f.files}`;
  const size = titleSizeOf(f.depth);
  const weight = f.depth === 0 ? 700 : 500;
  const room = f.width - 8;
  if (textWidth(full, font, size, weight) <= room) return full;
  let cut = own.length;
  while (cut > 1 && textWidth(own.slice(0, cut), font, size, weight) > room) cut -= 1;
  return own.slice(0, cut);
}

/** Whichever of the two inks reads better on `fill`. */
export function inkOn(fill: string, palette: AuditPalette): string {
  const plain = contrastRatio(palette.ink, fill) ?? 0;
  const inverse = contrastRatio(palette.inkInverse, fill) ?? 0;
  return inverse > plain ? palette.inkInverse : palette.ink;
}

/** Rough width of a character of Oswald, the theme's condensed face, at 12px: what a label is cut by where no canvas
 *  can measure it, as under jsdom. */
const CHAR_AT_12 = 6.2;

let measurer: OffscreenCanvasRenderingContext2D | null | undefined;

/** `s`'s width set in `font` at `size` and `weight`, measured where the page can, else estimated. */
function textWidth(s: string, font: string, size: number, weight = 400): number {
  measurer ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
  if (!measurer) return s.length * CHAR_AT_12 * (size / 12) * (weight >= 700 ? 1.11 : 1);
  measurer.font = `${weight} ${size}px ${font}`;
  return measurer.measureText(s).width;
}
/** How far a cell is washed to gray by its priority (the map omits the default, 3), keeping 100, 90, 75, 55, and 30% of its
 *  color for 1 to 5, and an ignored one nearly all the way, so the areas that take the budget stand out. */
const GRAY_BY_PRIORITY = [0, 0.1, 0.25, 0.45, 0.7];
const grayOfTier = (area: AuditArea): number => (area.tier === 'off' ? 0.85 : (GRAY_BY_PRIORITY[(area.priority ?? 3) - 1] ?? 0));

/** A label line's height. */
const LINE = 15;

/** Room the pass dots take at a cell's top right, which its label stops short of. */
const dotsRoom = (pips: number, width: number) => (pips > 0 ? Math.min(pips, pipsPerRowIn(width)) * 6 + 4 : 0);


/** An area's label as the lines its cell has room for, broken after dots, the last cut short if it must be. */
function labelLines(area: AuditArea, cell: MapCell, font: string, pips: number): string[] {
  const room = cell.height - 6 - (area.queue !== null ? 17 : 0);
  const label = labelIn(area.name ?? area.id, cell.parent);
  const perChar = textWidth(label, font, 12) / Math.max(1, label.length);
  return wrapAtDots(label, Math.floor((cell.width - 8 - dotsRoom(pips, cell.width)) / perChar), Math.max(1, Math.floor(room / LINE)));
}

function cellData(
  area: AuditArea, cell: MapCell, palette: AuditPalette, heat: HeatScale, phase: AuditPhase | undefined, lit: boolean, upcoming: number,
  estimate: number | undefined, glyph: string | undefined, gray = 0, value?: number | null, bare = false, liveColor?: string, litColor?: string,
): AuditCellData {
  // Shaded by another metric (`value` given), an area with none is drawn as never audited is, and every other by its value.
  const tone = value === undefined ? toneOf(area) : value === null ? 'unaudited' : { left: value };
  // An estimate older than its files' last changes wears a cut corner; its color stays the heat its estimate gives,
  // since a color washed toward the panel reads as another estimate.
  const worn = !bare && value === undefined && typeof tone === 'object' && changedSincePass(area);
  const toned = tone === 'settled' ? palette.settled : tone === 'unaudited' ? palette.uncharted : heatColorOf(palette.depth, heat.at, tone.left);
  const fill = gray > 0 ? grayOf(toned, gray) : toned;
  const ink = tone === 'unaudited' ? palette.ink : inkOn(fill, palette);
  const live = area.status === 'tonight';
  const labeled = cell.width > 52 && cell.height > 28;
  const showsQueue = area.queue !== null && area.queue <= upcoming && !live;
  return {
    kind: 'audit-cell',
    fill: { color: fill },
    ...(tone === 'unaudited' ? {
      over: { kind: 'hatch', color: grayOf(estimate === undefined || value !== undefined ? palette.hatch : rampAt(palette.depth, heat.at(estimate)), gray), size: 6, lineWidth: 1.6 },
    } : {}),
    ...(worn ? { worn } : {}),
    edge: palette.panel,
    ink,
    ...(labeled ? { label: labelLines(area, cell, palette.font.ui, bare ? 0 : pipCountOf(roundCountOf(area))) } : {}),
    ...(glyph ? { icon: glyphPathsOf(glyph) } : {}),
    ...(live ? { live: liveColor ?? (phase ? palette.phase[phase] : palette.live) } : {}),
    ...(tone === 'unaudited' && labeled ? { backing: palette.uncharted } : {}),
    font: palette.font.ui,
    numericFont: palette.font.numeric,
    ...(showsQueue ? { queue: area.queue! } : {}),
    ...(!bare && area.status === 'settled' ? { settled: true } : {}),
    dots: bare ? 0 : roundCountOf(area),
    ...(!bare && area.locked !== undefined ? { locked: true } : {}),
    ...(area.pinned ? { pinned: true } : {}),
    ...(area.fix ? { fix: area.fix } : {}),
    ...(area.flags?.length ? { flags: area.flags } : {}),
    ...(lit ? { glow: litColor ?? palette.live } : live && liveColor ? { glow: liveColor } : {}),
    pulse: 1,
  };
}

/** Every node the map needs for `areas` laid out as `frames` and `cells`, a live area outlined in its phase's color
 *  and the `lit` one glowing. */
export function auditNodeSpecs(
  areas: readonly AuditArea[],
  layout: { frames: readonly MapFrame[]; cells: readonly MapCell[] },
  palette: AuditPalette,
  phases: ReadonlyMap<string, AuditPhase> = new Map(),
  lit: string | null = null,
  /** How many places of the queue to number, from its head. */
  upcoming = Infinity,
  /** What a live run already estimates its areas hold: a never-audited one's hatching takes that heat. */
  estimates: ReadonlyMap<string, number> = new Map(),
  /** Each icon's glyph, by the name an area's `icon` gives. */
  glyphs: Readonly<Record<string, string>> = {},
  /** The areas to keep in color, the rest drawn gray; null keeps every area in color. */
  inColor: ReadonlySet<string> | null = null,
  /** How much color the rest lose, 0 to 1. */
  grayAmount = 1,
  /** The heat scale the cells are shaded on; by default the one `areas` themselves set. */
  heat: HeatScale = heatScaleOf(areas),
  /** Each area's value on another metric to shade by, on `heat`; null shades by defects left. */
  values: ReadonlyMap<string, number | null> | null = null,
  /** Draw only the shading, labels, queue numbers, pins and live cells breathing: none of the audit history's marks. */
  bare = false,
  /** How high each area stands, in pixels; given, every cell sits at the top level, drawn back to front (`backToFront`),
   *  so a tall one's lid covers the cells behind it whatever frame they are in. */
  rises: ReadonlyMap<string, number> | null = null,
  /** A live area's color where the page names one, over its phase's: its cell breathes toward it and glows in it. */
  liveColors: ReadonlyMap<string, string> | null = null,
  /** Let a frame be picked by its title band, selecting the whole group; set once per scene, since a sync never changes
   *  a node's `pickable`. */
  framesPickable = false,
  /** The `lit` area's glow, in place of the live color. */
  litColor?: string,
): AuditNodeSpec[] {
  const byId = new Map(areas.map((a) => [a.id, a]));
  const frameBox = new Map(layout.frames.map((f) => [f.name, f]));
  const out: AuditNodeSpec[] = [];
  const cells: { c: MapCell; data: AuditCellData; rise: number }[] = [];
  // Frames come in the order the layout made them, each after its parent; cells after every frame.
  for (const f of layout.frames) {
    const parent = f.parent === null ? undefined : frameBox.get(f.parent);
    const title = frameTitle(f, palette.font.ui);
    const band = f.depth === 0 ? palette.panel : palette.band;
    const data: AuditFrameData = {
      kind: 'audit-frame', edge: palette.ink, band, ink: inkOn(band, palette), font: palette.font.ui, size: titleSizeOf(f.depth), depth: f.depth, ...(title ? { title } : {}),
    };
    out.push({ id: frameIdOf(f.name), parent: f.parent === null ? null : frameIdOf(f.parent), pickable: framesPickable, pose: poseIn(f, parent), data });
  }
  for (const c of rises ? backToFront(layout.cells, rises) : layout.cells) {
    const area = byId.get(c.id);
    if (!area) continue;
    const parent = rises || c.parent === null ? undefined : frameBox.get(c.parent);
    const data = cellData(area, c, palette, heat, phases.get(area.id), area.id === lit, upcoming, estimates.get(area.id),
      area.icon !== undefined && Object.hasOwn(glyphs, area.icon) ? glyphs[area.icon] : undefined, Math.max(inColor !== null && !inColor.has(area.id) ? grayAmount : 0, grayOfTier(area)),
      values ? values.get(area.id) ?? null : undefined, bare, liveColors?.get(area.id), litColor);
    const rise = rises?.get(area.id) ?? 0;
    const shown = area.tier === 'off' ? { ...data, ignored: palette.hatch } : data;
    out.push({
      id: asNodeId(c.id), parent: rises || c.parent === null ? null : frameIdOf(c.parent), pickable: true,
      pose: poseIn(c, parent), data: rise > 0 ? { ...shown, rise } : shown,
    });
    cells.push({ c, data: rise > 0 ? { ...shown, rise } : shown, rise });
  }
  return [...out, ...breathSpecsIn(cells)];
}

/** Whether `b` sits where `a`'s walls and lid rise into, above or to the right of it, so `a` must be drawn after `b`. */
const behind = (b: Box, a: Box, rise: number): boolean => {
  const { dx, dy } = riseOffsetOf(rise);
  const overlaps = (lo: number, hi: number, from: number, to: number) => lo < to && hi > from;
  const above = b.y + b.height <= a.y + 0.5 && b.y + b.height > a.y + dy && overlaps(b.x, b.x + b.width, a.x, a.x + a.width + dx);
  const right = b.x >= a.x + a.width - 0.5 && b.x < a.x + a.width + dx && overlaps(b.y, b.y + b.height, a.y + dy, a.y + a.height);
  return above || right;
};

/** A cell's data with no breath of its own. */
const stillOf = ({ live: _live, ...data }: AuditCellData): AuditCellData => data;

/** What a cell standing `rise` high covers on screen: its footprint and its lid, up and to the right. */
const extentOf = (c: Box, rise: number) => {
  const { dx, dy } = riseOffsetOf(rise);
  return { x0: c.x, x1: c.x + c.width + dx, y0: c.y + dy, y1: c.y + c.height };
};

/**
 * The breath layer's nodes for `cells`, in the map's draw order: each live cell's breathing copy, then a still copy of
 * every raised cell drawn after it whose prism overlaps it, so a cell standing in front still hides the breath.
 */
const breathSpecsIn = (cells: readonly { c: MapCell; data: AuditCellData; rise: number }[]): AuditNodeSpec[] =>
  cells.flatMap(({ c, data, rise }, i) => {
    if (!data.live) return [];
    const at = extentOf(c, rise);
    const front = rise > 0 ? cells.slice(i + 1).filter((o) => {
      if (o.rise === 0) return false;
      const e = extentOf(o.c, o.rise);
      return e.x0 < at.x1 && e.x1 > at.x0 && e.y0 < at.y1 && e.y1 > at.y0;
    }) : [];
    return [
      breathSpecFor(c.id, poseIn(c, undefined), data),
      ...front.map((o) => breathSpecFor(`${c.id}~${o.c.id}`, poseIn(o.c, undefined), stillOf(o.data))),
    ];
  });

/**
 * Cells in the order a raised map draws them. Flat ones first, since nothing of theirs leaves their own footprint;
 * then the raised, each after every cell its walls and lid rise into, so it covers them and nothing behind it covers
 * it. A pinwheel of raised cells with no such order falls back to drawing those further up and right first.
 */
export const backToFront = <T extends Box & { id: string }>(cells: readonly T[], rises: ReadonlyMap<string, number>): T[] => {
  const riseOf = (c: T) => rises.get(c.id) ?? 0;
  const key = (c: T) => c.y + c.height / 2 - c.x - c.width / 2;
  const left = cells.filter((c) => riseOf(c) > 0).sort((a, b) => key(a) - key(b));
  const after = new Map(left.map((a) => [a, left.filter((b) => b !== a && behind(b, a, riseOf(a)))]));
  const raised: T[] = [];
  const drawn = new Set<T>();
  while (left.length > 0) {
    const i = Math.max(0, left.findIndex((a) => after.get(a)!.every((b) => drawn.has(b))));
    const [next] = left.splice(i, 1);
    raised.push(next!);
    drawn.add(next!);
  }
  return [...cells.filter((c) => riseOf(c) === 0), ...raised];
};

const samePose = (a: RectPose, b: RectPose) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * Make `scene` hold exactly `specs`, outside its history: a node whose id stays keeps its identity, moved if its parent changed, so the
 * selection on it survives a refresh. A frame is picked only where the page lets it be, and then by its title band alone.
 */
export function syncAuditScene(scene: AuditScene, specs: readonly AuditNodeSpec[]): void {
  const wanted = new Map(specs.map((s) => [s.id, s]));
  scene.untracked(() => {
    // Specs list a parent before its children, so a node's new parent is in place, under its own, when it moves.
    for (const spec of specs) {
      const node = scene.get(spec.id);
      if (!node) {
        scene.add({ id: spec.id, kind: 'mark', layer: spec.layer ?? 'map', parent: spec.parent, pose: spec.pose, data: spec.data, ...(spec.pickable ? {} : { pickable: false }) });
        continue;
      }
      if (node.parent !== spec.parent) scene.move(spec.id, spec.parent);
      if (!samePose(node.pose, spec.pose)) scene.setPose(spec.id, spec.pose);
      // The breath is the page's to drive between refreshes (`breathe`), so a refresh keeps where it stands.
      const data = node.data.kind === 'audit-cell' && spec.data.kind === 'audit-cell' ? { ...spec.data, pulse: node.data.pulse } : spec.data;
      if (!deepEqual(node.data, data)) scene.update(spec.id, { data });
    }
    // Every node still wanted has moved out from under those going, so removing them takes nothing kept.
    const gone = [...scene.nodes.values()].filter((n) => !wanted.has(n.id)).map((n) => n.id);
    if (gone.length > 0) scene.removeMany(gone);
    // Siblings paint in the specs' order, which a raised map's back-to-front drawing depends on.
    const byParent = new Map<NodeId | null, NodeId[]>();
    for (const spec of specs) byParent.set(spec.parent, [...(byParent.get(spec.parent) ?? []), spec.id]);
    for (const [parent, ids] of byParent) {
      const now = parent === null ? scene.roots : scene.childrenOf(parent);
      if (now.length === ids.length && now.every((id, i) => id === ids[i])) continue;
      ids.forEach((id, i) => scene.reorder(id, i));
    }
  });
}

/** Set the recut flash on `ids` to `opacity` in `color`, 0 taking it off. */
export function flashRecut(scene: AuditScene, ids: readonly NodeId[], color: string, opacity: number): void {
  scene.untracked(() => {
    for (const id of ids) {
      const node = scene.get(id);
      if (node?.data.kind !== 'audit-cell') continue;
      const { recut: _, ...rest } = node.data;
      scene.update(id, { data: opacity > 0 ? { ...rest, recut: { color, opacity } } : rest });
    }
  });
}
