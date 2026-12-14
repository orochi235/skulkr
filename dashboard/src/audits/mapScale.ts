import type { Box } from './mapLayout';

/** A swatch's side the scale aims for, in pixels: about a legend line's height. */
const TARGET_SIDE = 16;

/** The round counts a swatch may stand for: 1, 2, 5, 10, 20, 50… */
const niceNear = (n: number) => {
  const step = 10 ** Math.floor(Math.log10(n));
  const best = [1, 2, 5, 10].map((m) => m * step).reduce((a, b) => (Math.abs(Math.log(b / n)) < Math.abs(Math.log(a / n)) ? b : a));
  return Math.max(1, best);
};

/** The map's scale: a square of `side` pixels and the round `count` of size units (files or lines) a cell that big
 *  holds, from the room the laid-out cells give each unit; null while nothing is laid out. Measured from the cells as
 *  drawn, so the frames' padding is already taken out. */
export function mapScaleOf(
  cells: readonly (Box & { readonly id: string })[],
  areas: readonly { readonly id: string; readonly files: number; readonly size?: number }[],
): { side: number; count: number } | null {
  const sizeOf = new Map(areas.map((a) => [a.id, a.size ?? a.files]));
  let px = 0, units = 0;
  for (const c of cells) {
    const n = sizeOf.get(c.id) ?? 0;
    if (n <= 0 || c.width <= 0 || c.height <= 0) continue;
    px += c.width * c.height;
    units += n;
  }
  if (px <= 0 || units <= 0) return null;
  const perUnit = px / units;
  const count = niceNear((TARGET_SIDE * TARGET_SIDE) / perUnit);
  return { side: Math.sqrt(count * perUnit), count };
}
