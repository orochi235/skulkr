/** The delve chart's measures, in SVG units: a column's pitch, a tile's front, and how far its top and side faces
 *  recede, up and to the right. */
export const PITCH = 38;
export const TILE_W = 28;
export const TILE_H = 7;
export const DEPTH = 8;

/** A tile's top and side faces over its front at (`x`, `y`), `h` tall. */
export const topOf = (x: number, y: number) => `${x},${y} ${x + DEPTH},${y - DEPTH} ${x + TILE_W + DEPTH},${y - DEPTH} ${x + TILE_W},${y}`;
export const sideOf = (x: number, y: number, h = TILE_H) =>
  `${x + TILE_W},${y} ${x + TILE_W + DEPTH},${y - DEPTH} ${x + TILE_W + DEPTH},${y + h - DEPTH} ${x + TILE_W},${y + h}`;
