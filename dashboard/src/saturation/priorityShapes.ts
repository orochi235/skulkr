/** Each priority's shape and color, drawn before an area's name (`PriorityIcon`) and in the context menu, as glyphs. */
import type { IconGlyph } from '@weasel-js/icons';
import { PRIORITIES } from './priority';

/** A star of `n` points about the 12-unit box's center, its inner corners at `inner` of its tips' radius. */
const starPoints = (n: number, inner: number, r = 5.8, cy = 6.2): string =>
  Array.from({ length: 2 * n }, (_, i) => {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const d = i % 2 ? r * inner : r;
    return `${(6 + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
  }).join(' ');

/** `scale` about the box's center: the stars are drawn past their box, since a star fills less of it than a circle does. */
const star = (color: string, points: string, scale: number) =>
  `<polygon points="${points}" transform="translate(6 6) scale(${scale}) translate(-6 -6)" style="fill:var(${color});stroke:none"/>`;
const circle = (color: string, r: number) => `<circle cx="6" cy="6" r="${r}" style="fill:var(${color});stroke:none"/>`;

/** Each priority's shape as SVG on a 12-unit box, in World of Warcraft's item quality colors as the theme's swatches give
 *  them (common's white skipped, unseen on a light page): 1 a nine-pointed star, legendary; 2 a five-pointed one, epic;
 *  3 a circle, rare; 4 a ring as wide, its stroke's outer edge at 3's radius (3.9 + 1.4 / 2 = 4.6), uncommon; 5 a smaller
 *  circle, poor. */
export const PRIORITY_SHAPES: Readonly<Record<number, string>> = {
  1: star('--wzl-swatch-amber', starPoints(9, 0.4, 6, 6.18), 1.35),
  2: star('--wzl-swatch-violet', starPoints(5, 0.42), 1.2),
  3: circle('--wzl-swatch-blue', 4.6),
  4: '<circle cx="6" cy="6" r="3.9" style="fill:none;stroke:var(--wzl-swatch-green);stroke-width:1.4"/>',
  5: circle('--wzl-gray-400', 3.2),
};

/** The shapes as glyphs, `priority1` to `priority5`, centered on the icon registry's 20-unit frame. */
export const PRIORITY_GLYPHS: Readonly<Record<string, IconGlyph>> = Object.fromEntries(PRIORITIES.map((p) => [`priority${p}`,
  { body: `<g transform="translate(10 10) scale(1.2) translate(-6 -6)">${PRIORITY_SHAPES[p]}</g>`, group: 'Status', tags: ['priority'] }]));
