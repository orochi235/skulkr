/** Rough width of a character of Oswald, the theme's condensed face, at 12px: what text is laid out by where no canvas
 *  can measure it, as under jsdom. */
const CHAR_AT_12 = 6.2;

let measurer: OffscreenCanvasRenderingContext2D | null | undefined;

/** `s`'s width set in `font` (a family a canvas takes, not a custom property) at `size` and `weight`, measured where the
 *  page can, else estimated. */
export function textWidth(s: string, font: string, size: number, weight = 400): number {
  measurer ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
  if (!measurer || !font) return s.length * CHAR_AT_12 * (size / 12) * (weight >= 700 ? 1.11 : 1);
  measurer.font = `${weight} ${size}px ${font}`;
  return measurer.measureText(s).width;
}

/** The family a custom property such as `--wzl-font-numeric` holds at the document's root, for `textWidth`; empty where
 *  there is no document. */
export const rootFontOf = (property: string): string =>
  (typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(property).trim());
