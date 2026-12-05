import { useLayoutEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Box, layoutMap } from './mapLayout';
import { riseOffsetOf } from './auditPainter';
import { frameIdOf } from './auditScene';
import s from './MapArrow.module.css';

const SHAFT = 16;
const HEAD = { width: 52, length: 44 } as const;
/** The room between each end of the arrow and the box it touches. */
const GAP = 4;

interface Point { readonly x: number; readonly y: number }

/** Where the ray from `box`'s center along unit `u` leaves the box, `gap` past its edge. */
const edgeOf = (box: Box, ux: number, uy: number, gap: number): Point => {
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const t = Math.min(ux ? box.width / 2 / Math.abs(ux) : Infinity, uy ? box.height / 2 / Math.abs(uy) : Infinity) + gap;
  return { x: cx + ux * t, y: cy + uy * t };
};

/** A big arrow's outline from box `from` to box `to`, tail on `from`'s edge and tip on `to`'s, both in one frame of
 *  pixels; null where the boxes sit too close for an arrow to fit between them. */
export function arrowBetween(from: Box, to: Box): string | null {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2), dy = to.y + to.height / 2 - (from.y + from.height / 2);
  const d = Math.hypot(dx, dy);
  if (d < 1) return null;
  const ux = dx / d, uy = dy / d;
  const tail = edgeOf(from, ux, uy, GAP);
  const tip = edgeOf(to, -ux, -uy, GAP);
  const length = (tip.x - tail.x) * ux + (tip.y - tail.y) * uy;
  if (length < HEAD.length) return null;
  // Measured back from the tip along the arrow, and across it.
  const px = -uy, py = ux;
  const at = (back: number, across: number) => `${(tip.x - ux * back + px * across).toFixed(1)},${(tip.y - uy * back + py * across).toFixed(1)}`;
  return [
    at(0, 0), at(HEAD.length, HEAD.width / 2), at(HEAD.length, SHAFT / 2),
    at(length, SHAFT / 2), at(length, -SHAFT / 2), at(HEAD.length, -SHAFT / 2), at(HEAD.length, -HEAD.width / 2),
  ].join(' ');
}

/** Where `id`'s cell stands, its lid where it rises, or the frame `id` names (`frameIdOf`); null where the map shows neither. */
export const pointedBoxIn = (layout: ReturnType<typeof layoutMap>, rises: ReadonlyMap<string, number> | null, id: string | null): Box | null => {
  if (!id) return null;
  const cell = layout.cells.find((c) => c.id === id);
  if (!cell) return layout.frames.find((f) => frameIdOf(f.name) === id) ?? null;
  const { dx, dy } = riseOffsetOf(rises?.get(id) ?? 0);
  return { x: cell.x + dx, y: cell.y + dy, width: cell.width, height: cell.height };
};

/** An arrow over the whole page, from `from` (in the viewport) to `box` (in the map host's pixels); it takes no pointer
 *  events. */
export function MapArrow({ box, from, host, color }: { box: Box; from: DOMRect; host: RefObject<HTMLElement | null>; color: string }) {
  const [origin, setOrigin] = useState<Point | null>(null);
  useLayoutEffect(() => {
    const r = host.current?.getBoundingClientRect();
    setOrigin(r ? { x: r.x, y: r.y } : null);
  }, [host, box, from]);
  if (!origin) return null;
  const points = arrowBetween({ x: from.x, y: from.y, width: from.width, height: from.height }, { ...box, x: box.x + origin.x, y: box.y + origin.y });
  if (!points) return null;
  return createPortal(
    <svg className={s.arrow} aria-hidden="true">
      <polygon points={points} fill={color} />
    </svg>,
    document.body,
  );
}
