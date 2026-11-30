/** The pin's and padlock's shapes, one definition for the map's painter and the page's SVG marks. */

/** A pin's width as a share of its height: a round head over a needle. */
export const PIN_WIDTH = 0.7;
/** A padlock's width as a share of its height. */
export const LOCK_WIDTH = 0.8;

/** A pin `size` tall, centered on `cx`, its top at `top`: its head's circle and its needle's line. */
export function pinShapeAt(cx: number, top: number, size: number) {
  const r = size * 0.26;
  return { head: { cx, cy: top + r, r }, needle: { x: cx, from: top + r, to: top + size, width: Math.max(1, size * 0.1) } };
}

/** A padlock `size` tall, centered on `cx`, its top at `top`: its solid body and its shackle's path. */
export function padlockShapeAt(cx: number, top: number, size: number) {
  const w = size * 0.6;
  const bodyTop = top + size * 0.45;
  const r = w * 0.32;
  const thick = Math.max(1, size * 0.1);
  return {
    body: { x: cx - w / 2, y: bodyTop, width: w, height: top + size - bodyTop },
    shackle: { d: `M ${cx - r} ${bodyTop} V ${top + r + thick / 2} A ${r} ${r} 0 0 1 ${cx + r} ${top + r + thick / 2} V ${bodyTop}`, width: thick },
  };
}

/** A wrench on the 20×20 glyph grid (`glyph.ts`), jaw up and right: an area waiting in the fix queue. No icon set the
 *  dashboard draws from has one. */
export const WRENCH_GLYPH = '<path d="M5.83 16.29 L10.55 11.57 L11.34 11.83 L12.17 11.94 L13.00 11.87 L13.80 11.65 L14.54 11.26 L15.19 10.74 L15.73 10.11 L16.13 9.38 L16.38 8.58 L16.46 7.75 L16.38 6.92 L16.14 6.12 L14.24 8.02 L11.98 5.76 L13.88 3.86 L13.08 3.62 L12.25 3.54 L11.42 3.62 L10.62 3.87 L9.89 4.27 L9.26 4.81 L8.74 5.46 L8.35 6.20 L8.13 7.00 L8.06 7.83 L8.17 8.66 L8.43 9.45 L3.71 14.17 Z"/>';

/** The wrench filled: an area whose fix run is live. */
export const WRENCH_FILLED_GLYPH = '<path d="M5.83 16.29 L10.55 11.57 L11.34 11.83 L12.17 11.94 L13.00 11.87 L13.80 11.65 L14.54 11.26 L15.19 10.74 L15.73 10.11 L16.13 9.38 L16.38 8.58 L16.46 7.75 L16.38 6.92 L16.14 6.12 L14.24 8.02 L11.98 5.76 L13.88 3.86 L13.08 3.62 L12.25 3.54 L11.42 3.62 L10.62 3.87 L9.89 4.27 L9.26 4.81 L8.74 5.46 L8.35 6.20 L8.13 7.00 L8.06 7.83 L8.17 8.66 L8.43 9.45 L3.71 14.17 Z" fill="currentColor"/>';

const RADIO_RING = '<path d="M3.25 10 A6.75 6.75 0 1 0 16.75 10 A6.75 6.75 0 1 0 3.25 10 Z"/>';
const radioDot = (r: number) => `<path d="M${10 - r} 10 A${r} ${r} 0 1 0 ${10 + r} 10 A${r} ${r} 0 1 0 ${10 - r} 10 Z" fill="currentColor" stroke="none"/>`;

/** A radio button on the glyph grid, in place of the wrench for a spot fix: a small dot waiting. */
export const RADIO_GLYPH = RADIO_RING + radioDot(2.5);

/** The radio button with its dot filling the ring: a spot fix whose run is live. */
export const RADIO_FILLED_GLYPH = RADIO_RING + radioDot(4.5);

/** The glyph each fix-queue mark draws. */
export const FIX_GLYPHS: Readonly<Record<import('./skulkrMap.types').FixMark, string>> = {
  queued: WRENCH_GLYPH, fixing: WRENCH_FILLED_GLYPH, 'spot-queued': RADIO_GLYPH, 'spot-fixing': RADIO_FILLED_GLYPH,
};
