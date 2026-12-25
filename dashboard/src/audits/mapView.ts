import type { View } from '@weasel-js/core';
import type { Box } from './mapLayout';

/** The closest the map zooms in, in times its whole view. */
export const MAX_ZOOM = 12;

/** The zoom the map's names and marks are fitted at under `view`: its scale, down to a quarter octave, so they are laid out
 *  again a few times on the way in rather than every frame, and stand at most a fifth over their size between. */
export const fittedZoomOf = (view: View): number => Math.max(1, 2 ** (Math.floor(Math.log2(view.scale.x) * 4 + 1e-6) / 4));

/** Whether `view` shows the whole map. */
export const isHome = (view: View): boolean => view.x === 0 && view.y === 0 && view.scale.x === 1 && view.scale.y === 1;

/** Where `box`, on the whole map, is drawn under `view` on a canvas of `size`, cut to what shows of it; one out of sight is
 *  a point or line on the edge nearest it, so an arrow to it still points its way. */
export const boxInView = (box: Box, view: View, size: { readonly width: number; readonly height: number }): Box => {
  const span = (at: number, length: number, from: number, scale: number, room: number) => {
    const within = (v: number) => Math.min(room, Math.max(0, (v - from) * scale));
    return [within(at), within(at + length)] as const;
  };
  const [x0, x1] = span(box.x, box.width, view.x, view.scale.x, size.width);
  const [y0, y1] = span(box.y, box.height, view.y, view.scale.y, size.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};
