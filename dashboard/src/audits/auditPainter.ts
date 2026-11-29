/** How the audit map's nodes paint: an area's cell, and the frame of the package holding it. */
import { resolvePaintPattern, textCommandFromRuns, type DrawCommand, type NodeShapeEntry, type PosedPaint, type RectPose } from '@weasel-js/core';
import { circlePath, pathFromD, type Path } from '@weasel-js/geom';
import { glyphCommands, type GlyphPath } from './glyph';
import { mixOf, shadeOf } from './heat';
import { framePadOf, iconBoxIn, squarify } from './mapLayout';
import { LOCK_WIDTH, PIN_WIDTH, padlockShapeAt, pinShapeAt } from './markShapes';
import { outlineOpacityAt, surfaceMixAt } from './breath';

/** The room one pip (a pass dot, the open circle) takes along a cell's top edge, and between rows. */
const PIP = 6;

/** The most pips a row holds, as a lane's pass dots run in fives. */
const PIPS_PER_ROW = 5;

/** How many pips a row holds in a cell `width` wide, up to PIPS_PER_ROW; pips past that wrap to a row below. */
export const pipsPerRowIn = (width: number): number => Math.max(1, Math.min(PIPS_PER_ROW, Math.floor((width - 4) / PIP)));

/** How `passes` passes are tallied: a filled pip for each five, then an open one for each pass left over. */
export const passPipsOf = (passes: number): { readonly fives: number; readonly ones: number } =>
  ({ fives: Math.floor(passes / 5), ones: passes % 5 });

/** The pips a cell wears: its passes', as `passPipsOf` tallies them. */
export const pipCountOf = (passes: number): number => {
  const { fives, ones } = passPipsOf(passes);
  return fives + ones;
};

export interface AuditCellData {
  readonly kind: 'audit-cell';
  readonly fill: PosedPaint;
  /** Drawn over `fill`: the hatch on ground nobody has audited. */
  readonly over?: PosedPaint;
  readonly edge: string;
  readonly ink: string;
  /** Its name, a line each. */
  readonly label?: readonly string[];
  /** Its icon's shapes, centered in it under everything but its fill. */
  readonly icon?: readonly GlyphPath[];
  /** The outline's color while a live run holds it, which says how far the run has taken it. */
  readonly live?: string;
  /** A solid color its label lines sit on, where `over` would put a hatch under them. */
  readonly backing?: string;
  /** Its queue place, in the cell's corner. */
  readonly queue?: number;
  /** Its files changed since its last pass: a corner cut off in the edge color. */
  readonly worn?: boolean;
  /** A check in its corner: no audit is due. */
  readonly settled?: boolean;
  /** Its passes, drawn as `passPipsOf` tallies them. */
  readonly dots: number;
  /** An earlier round's unmerged branch holds it: a padlock in the queue number's corner, at its size, left of the pin. */
  readonly locked?: boolean;
  /** Pinned into every round until it settles: a pin in the queue number's corner, at its size, left of it. */
  readonly pinned?: boolean;
  /** A glow's color while something naming the area elsewhere on the page is hovered. */
  readonly glow?: string;
  /** The outline flashed on an area a round's recut made or split, fading as the page sets its opacity. */
  readonly recut?: { readonly color: string; readonly opacity: number };
  /** The live cell's breath, 1 at full and 0 at rest (`breath.ts`), which the page drives. */
  readonly pulse: number;
  /** The file counts of the parts it is cut into while it is still tracked whole: their seams drawn faintly across it. */
  readonly parts?: readonly number[];
  /** How high the cell stands off the map, in pixels: its lid drawn up and to the right of its footprint (`riseOffsetOf`),
   *  joined to it by its left and bottom walls. */
  readonly rise?: number;
  /** The faces its words and its numbers are set in. */
  readonly font: string;
  readonly numericFont: string;
}

export interface AuditFrameData {
  readonly kind: 'audit-frame';
  readonly edge: string;
  /** The title band's fill, under the title so it never sits on a cell's color; `ink` is chosen to read on it. */
  readonly band: string;
  readonly ink: string;
  readonly title?: string;
  readonly font: string;
  /** The title's size, smaller for a frame inside another. */
  readonly size: number;
  /** 0 for a top-level package, which draws a firmer edge than the frames inside it. */
  readonly depth: number;
}

export type AuditNodeData = AuditCellData | AuditFrameData;

/** How strongly an icon's ink shows: enough to read on any heat, faint beside the label. */
const ICON_INK = 0.3;

/** The side of a changed area's cut corner, in pixels. */
const CUT_PX = 12;
/**
 * The cell's edge inset by `by`, its bottom-left corner cut where the cell's `cut` (the worn corner's leg) reaches it:
 * the diagonal moved in by `by` too, so an outline runs parallel to the cut rather than over it.
 */
export const outline = (p: RectPose, by: number, cut: number): Path => {
  const c = cut - by * (2 - Math.SQRT2);
  if (c <= 0) return rect(p, by);
  const x0 = p.x + by, y0 = p.y + by, x1 = p.x + p.width - by, y1 = p.y + p.height - by;
  return pathFromD(`M ${x0} ${y0} H ${x1} V ${y1} H ${x0 + c} L ${x0} ${y1 - c} Z`);
};

const rect = (p: RectPose, by = 0): Path => ({ kind: 'rect', x: p.x + by, y: p.y + by, width: Math.max(0, p.width - 2 * by), height: Math.max(0, p.height - 2 * by) });

/** `y` is the text's top: a text command is top-anchored by default. */
const text = (x: number, y: number, s: string, color: string, font: string, size: number, weight = 400): DrawCommand =>
  textCommandFromRuns(x, y, [{ text: s, fill: { paint: { color } } }], { fontFamily: font, fontSize: size, fontWeight: weight });

/** A label line's height. */
const LINE = 15;

/** A solid backing under `s` set at `size` from (x + 2, y + 1), so the text never sits on a hatch or a fill. Its
 *  width is estimated from Oswald's average character, with room to spare. */
const chip = (x: number, y: number, s: string, size: number, color: string): DrawCommand[] =>
  filled({ kind: 'rect', x, y, width: s.length * size * 0.52 + 4, height: size + 3 }, { color });

/** The width `n` digits take at `size`, roughly: enough to set a number against the right edge. */
const digitsWidth = (n: number, size: number) => String(n).length * size * 0.5;

/** The size a queue number is set at in a cell `p`: 13px, or as large as fits a cell too small for that, down to 6. */
function queueSizeIn(queue: number, p: { width: number; height: number }): number {
  let size = 13;
  while (size > 6 && (digitsWidth(queue, size) > p.width - 2 || size > p.height - 2)) size -= 1;
  return size;
}

/** The map's pin at `cx`, `top`, `size` tall (`pinShapeAt`). */
function pinAt(cx: number, top: number, size: number, color: string): DrawCommand[] {
  const { head, needle } = pinShapeAt(cx, top, size);
  return [
    { kind: 'path', path: circlePath(head.cx, head.cy, head.r, 16), fill: { paint: { color } } },
    { kind: 'path', path: pathFromD(`M ${needle.x} ${needle.from} V ${needle.to}`), stroke: { paint: { color }, width: needle.width } },
  ];
}

/** The map's padlock at `cx`, `top`, `size` tall (`padlockShapeAt`). */
function padlockAt(cx: number, top: number, size: number, color: string): DrawCommand[] {
  const { body, shackle } = padlockShapeAt(cx, top, size);
  return [
    { kind: 'path', path: rect(body), fill: { paint: { color } } },
    { kind: 'path', path: pathFromD(shackle.d), stroke: { paint: { color }, width: shackle.width } },
  ];
}

function filled(path: Path, paint: PosedPaint): DrawCommand[] {
  const resolved = resolvePaintPattern(paint);
  return resolved ? [{ kind: 'path', path, fill: { paint: resolved } }] : [];
}

const GLOW = [[1.5, 1], [4.5, 0.5], [7.5, 0.22]] as const;

/** Where a cell `rise` pixels high draws its lid, from its footprint: up and to the right, steeper than 45° so height
 *  reads as height. */
export const riseOffsetOf = (rise: number): { readonly dx: number; readonly dy: number } => ({ dx: rise * 0.5, dy: -rise * 0.75 });

/** The outline of a cell standing `rise` high: its footprint, walls and lid as one hexagon. */
const prismOf = (p: RectPose, rise: number): Path => {
  const { dx, dy } = riseOffsetOf(rise);
  const x1 = p.x + p.width, y1 = p.y + p.height;
  return pathFromD(`M ${p.x} ${y1} L ${x1} ${y1} L ${x1 + dx} ${y1 + dy} L ${x1 + dx} ${p.y + dy} L ${p.x + dx} ${p.y + dy} L ${p.x} ${p.y} Z`);
};

/** How strongly the seams between a whole cell's parts show. */
export const SEAM_OPACITY = 0.7;

/** The boxes `parts` (file counts) take in `p`, laid out as the map would nest them. */
const partBoxesIn = (parts: readonly number[], p: RectPose) => squarify(parts.map((files, i) => ({ item: i, value: files })), p);

/** A seam's stroke in edge color `edge`. */
const seamOf = (path: Path, edge: string): DrawCommand => ({ kind: 'path', path, stroke: { paint: { color: edge, opacity: SEAM_OPACITY }, width: 1 } });

/** The seams a raised cell's parts carry down its walls: across the left wall where a seam meets the left edge, and
 *  across the bottom wall where one meets the bottom. */
function wallSeams(parts: readonly number[], p: RectPose, dx: number, dy: number, edge: string): DrawCommand[] {
  const y1 = p.y + p.height, x1 = p.x + p.width, near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  return partBoxesIn(parts, p).flatMap((b) => [
    ...(near(b.x, p.x) && b.y > p.y + 0.5 ? [seamOf(pathFromD(`M ${p.x} ${b.y} L ${p.x + dx} ${b.y + dy}`), edge)] : []),
    ...(near(b.y + b.height, y1) && b.x > p.x + 0.5 && b.x < x1 - 0.5 ? [seamOf(pathFromD(`M ${b.x} ${y1} L ${b.x + dx} ${y1 + dy}`), edge)] : []),
  ]);
}

/** How opaque a raised cell is, so the cells behind it show through. */
const RAISED_ALPHA = 0.8;

/** A raised cell, at `RAISED_ALPHA`: its left and bottom walls shaded from its fill, then the flat cell's own drawing
 *  moved up onto its lid. Its footprint is left to the panel under the map, since a group's alpha applies to each
 *  thing it draws, and a fill under the walls would show through them. A raised cell draws no live or recut outline:
 *  its lid and walls take that color instead, the live one breathing with the page and the recut one fading. */
function paintRaised(d: AuditCellData, p: RectPose, rise: number): DrawCommand[] {
  const { dx, dy } = riseOffsetOf(rise);
  const x1 = p.x + p.width, y1 = p.y + p.height;
  const base = 'color' in d.fill && typeof d.fill.color === 'string' ? d.fill.color : null;
  // A surface's own color with the flashes mixed in; a fill not in oklch (a fallback hex) keeps its walls in the edge color.
  const flashed = (own: string, shade: number): string => {
    const tint = (color: string) => (shade === 0 ? color : shadeOf(color, shade * 0.6) ?? color);
    let at = own;
    if (d.live) at = mixOf(at, tint(d.live), surfaceMixAt(d.pulse)) ?? tint(d.live);
    if (d.recut) at = mixOf(at, tint(d.recut.color), d.recut.opacity) ?? at;
    return at;
  };
  const wall = (shade: number) => ({ color: flashed((base && shadeOf(base, shade)) ?? d.edge, shade) });
  const { live: _live, recut: _recut, ...plain } = d;
  const lid: AuditCellData = { ...plain, fill: base && (d.live || d.recut) ? { color: flashed(base, 0) } : d.fill };
  return [{ kind: 'group', alpha: RAISED_ALPHA, children: [
    ...filled(pathFromD(`M ${p.x} ${p.y} L ${p.x + dx} ${p.y + dy} L ${p.x + dx} ${y1 + dy} L ${p.x} ${y1} Z`), wall(0.45)),
    ...filled(pathFromD(`M ${p.x} ${y1} L ${p.x + dx} ${y1 + dy} L ${x1 + dx} ${y1 + dy} L ${x1} ${y1} Z`), wall(0.25)),
    ...(d.parts ? wallSeams(d.parts, p, dx, dy, d.edge) : []),
    { kind: 'path', path: prismOf(p, rise), stroke: { paint: { color: d.edge }, width: 0.5 } },
    { kind: 'group', transform: new Float32Array([1, 0, 0, 0, 1, 0, dx, dy, 1]), children: paintFlat(lid, p) },
  ] }];
}

function paintCell(d: AuditCellData, p: RectPose): DrawCommand[] {
  return d.rise ? paintRaised(d, p, d.rise) : paintFlat(d, p);
}

function paintFlat(d: AuditCellData, p: RectPose): DrawCommand[] {
  const out: DrawCommand[] = [
    ...filled(rect(p), d.fill),
    ...(d.over ? filled(rect(p), d.over) : []),
    { kind: 'path', path: rect(p), stroke: { paint: { color: d.edge }, width: 0.5 } },
  ];
  if (d.parts) out.push(...partBoxesIn(d.parts, p).map((b) => seamOf(rect(b), d.edge)));
  const iconBox = d.icon ? iconBoxIn(p) : null;
  if (d.icon && iconBox) {
    // Solid ink mixed into the fill, as a stencil: faded ink would darken wherever the glyph's own shapes overlap.
    const solid = 'color' in d.fill && typeof d.fill.color === 'string' ? mixOf(d.fill.color, d.ink, ICON_INK) : null;
    out.push(glyphCommands(d.icon, { x: iconBox.x, y: iconBox.y, size: iconBox.width }, solid ?? d.ink, solid ? 1 : ICON_INK));
  }
  // One size for every cell, shrunk only where a cell is too small to hold it.
  const cut = d.worn ? Math.min(Math.min(p.width, p.height) * 0.45, CUT_PX) : 0;
  if (d.worn) {
    const x = p.x, y = p.y + p.height;
    out.push(...filled(pathFromD(`M ${x} ${y} L ${x} ${y - cut} L ${x + cut} ${y} Z`), { color: d.edge }));
  }
  if (d.live) out.push({ kind: 'path', path: outline(p, 5, cut), stroke: { paint: { color: d.live, opacity: outlineOpacityAt(d.pulse) }, width: 9.5 } });
  if (d.recut) out.push({ kind: 'path', path: outline(p, 2, cut), stroke: { paint: { color: d.recut.color, opacity: d.recut.opacity }, width: 4 } });
  // Drawn inward, since a neighbor paints over anything outside the cell.
  if (d.glow) for (const [by, opacity] of GLOW) out.push({ kind: 'path', path: outline(p, by, cut), stroke: { paint: { color: d.glow, opacity }, width: 3 } });
  if (d.settled && p.width >= 16 && p.height >= 16) {
    const x = p.x + p.width - 13, y = p.y + p.height - 12;
    const check = pathFromD(`M ${x} ${y + 4} L ${x + 3} ${y + 7} L ${x + 9} ${y}`);
    out.push({ kind: 'path', path: check, stroke: { paint: { color: d.ink, opacity: 0.8 }, width: 1.6 } });
  }
  // Drawn right to left: filled fives, then open ones. A row holds what the cell's width does; the rest
  // wrap below, as long as the cell is tall enough.
  const { fives, ones } = passPipsOf(d.dots);
  const dotCount = fives + ones;
  const pips = pipCountOf(d.dots);
  const perRow = pipsPerRowIn(p.width);
  const rows = Math.ceil(pips / perRow);
  if (pips > 0 && p.width >= 10 && p.height >= 4 + rows * PIP) {
    const at = (i: number) => ({ x: p.x + p.width - 5 - (i % perRow) * PIP, y: p.y + 5 + Math.floor(i / perRow) * PIP });
    const ink = { color: d.ink, opacity: 0.85 };
    for (let i = 0; i < dotCount; i++) {
      const c = at(i);
      out.push(i < fives
        ? { kind: 'path', path: circlePath(c.x, c.y, 2, 12), fill: { paint: ink } }
        : { kind: 'path', path: circlePath(c.x, c.y, 1.6, 12), stroke: { paint: ink, width: 1 } });
    }
  }
  const texts: DrawCommand[] = [];
  const lines = d.label ?? [];
  lines.forEach((line, i) => {
    const y = p.y + 3 + i * LINE;
    if (d.backing) texts.push(...chip(p.x + 2, y - 1, line, 12, d.backing));
    texts.push(text(p.x + 4, y, line, d.ink, d.font, 12));
  });
  // The queue number, the pin and the padlock share the cell's bottom-right corner and its size, right to left.
  const corner = d.queue !== undefined || d.pinned || d.locked ? queueSizeIn(d.queue ?? 0, p) : 0;
  const numberWidth = d.queue !== undefined ? digitsWidth(d.queue, corner) : 0;
  const pinWidth = d.pinned ? corner * PIN_WIDTH : 0;
  const lockWidth = d.locked ? corner * LOCK_WIDTH : 0;
  const inset = Math.min(4, (p.width - numberWidth - pinWidth - lockWidth) / 2);
  const top = p.y + p.height - corner - Math.min(4, (p.height - corner) / 2);
  const right = p.x + p.width - inset;
  if (d.queue !== undefined) texts.push(text(right - numberWidth, top, String(d.queue), d.ink, d.numericFont, corner, 700));
  if (d.pinned) texts.push(...pinAt(right - numberWidth - pinWidth * 0.6, top, corner, d.ink));
  if (d.locked) texts.push(...padlockAt(right - numberWidth - pinWidth - lockWidth * 0.55, top, corner, d.ink));
  // The clip keeps a label inside its own cell where its width was only estimated.
  if (texts.length > 0) out.push({ kind: 'group', clip: rect(p, 1), children: texts });
  return out;
}

function paintFrame(d: AuditFrameData, p: RectPose): DrawCommand[] {
  // Top and bottom edges only: side edges would stand between areas the layout lines up across frames.
  const edges = pathFromD(`M ${p.x} ${p.y + 0.5} H ${p.x + p.width} M ${p.x} ${p.y + p.height - 0.5} H ${p.x + p.width}`);
  const out: DrawCommand[] = [{ kind: 'path', path: edges, stroke: { paint: { color: d.edge, opacity: d.depth === 0 ? 0.55 : 0.3 }, width: 1 } }];
  if (d.title) {
    const room = framePadOf(d.depth).title;
    out.push(...filled(rect({ ...p, height: Math.min(p.height, room) }, 0.5), { color: d.band }));
    out.push({ kind: 'group', clip: rect({ ...p, height: Math.min(p.height, room) }, 1), children: [text(p.x + 4, p.y + 2, d.title, d.ink, d.font, d.size, d.depth === 0 ? 700 : 500)] });
  }
  return out;
}

const isAudit = (data: unknown): data is AuditNodeData => {
  const kind = (data as { kind?: unknown } | null)?.kind;
  return kind === 'audit-cell' || kind === 'audit-frame';
};

/** Claims the audit map's nodes; a cell picks by its whole box. */
export const AUDIT_PAINTER: NodeShapeEntry<AuditNodeData, RectPose> = {
  id: 'app:audit-map',
  matches: (node) => isAudit(node.data),
  paint: (node, pose) => (node.data.kind === 'audit-cell' ? paintCell(node.data, pose) : paintFrame(node.data, pose)),
  drawsLabel: true,
  silhouette: (node, p) => (node.data.kind === 'audit-cell' && node.data.rise ? prismOf(p, node.data.rise) : rect(p)),
  bounds: (node, p) => {
    const { dx, dy } = riseOffsetOf(node.data.kind === 'audit-cell' ? node.data.rise ?? 0 : 0);
    return { x: p.x - 2, y: p.y + dy - 2, width: p.width + dx + 4, height: p.height - dy + 4 };
  },
};
