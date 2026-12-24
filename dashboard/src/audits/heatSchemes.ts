import type { ProjectColors } from '@shared/projectColors';

/**
 * The heat ramps the prefs offer: the repository's own, built from its colors, the theme's thermal ramp, and pezlie's sequential ramps (its `wall/src/tint.ts`,
 * copied 2026-11-22, since pezlie is no dependency). Each is resampled to the map's five stops in oklch, the form the
 * map mixes between.
 */
const MAGMA = ['#000004', '#1c1044', '#4f127b', '#812581', '#b5367a', '#e55964', '#fb8761', '#fec287'] as const;

export const HEAT_RAMPS = {
  ember: ['#3a3a3f', '#e8c478'],
  ice: ['#12233a', '#a9e2f3'],
  moss: ['#16281c', '#b7e07a'],
  viridis: ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30'],
  magma: MAGMA,
  // Magma without its near-black end, for a lens whose far end should still read as a color.
  dusk: MAGMA.slice(1),
  inferno: ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fcffa4'],
  ironbow: ['#00000a', '#1a0a52', '#4a0a7a', '#8a1a6a', '#c43e2f', '#e8721a', '#f9b70a', '#ffffe0'],
  whitehot: ['#000000', '#ffffff'],
} as const;

/** `project` is the ramp of the repository shown (`projectRamp.ts`), and `thermal` the theme's, `palette.module.css`'s
 *  `--audit-depth-*`. */
export const HEAT_SCHEMES = ['project', 'thermal', ...Object.keys(HEAT_RAMPS)] as readonly HeatScheme[];
export type HeatScheme = 'project' | 'thermal' | keyof typeof HEAT_RAMPS;

const STOPS = 5;

const rgbOf = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** sRGB (0 to 1) as oklch's lightness, chroma, and hue, by Björn Ottosson's matrices. */
function lchOf([r, g, b]: [number, number, number]): [number, number, number] {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, Bb);
  const H = C < 1e-4 ? 0 : ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360;
  return [L, C, H];
}

const oklch = ([L, C, H]: readonly [number, number, number]) => `oklch(${L.toFixed(4)} ${C.toFixed(4)} ${H.toFixed(2)})`;

/** Five stops, oklch strings, darkest first. */
export type HeatStops = readonly [string, string, string, string, string];

/** The project ramp's lightness at each stop, and how much of its color each takes: a repository's colors may be light or
 *  vivid, so they give only the hue and how colorful it is. */
const PROJECT_LIGHTNESS = [0.25, 0.42, 0.59, 0.76, 0.92];
const PROJECT_CHROMA = [0.6, 0.9, 1, 0.9, 0.55];
/** The least and most color a project ramp takes, so a slate background still reads as a hue; one under `gray` stays gray. */
const CHROMA = { gray: 0.02, min: 0.1, max: 0.2 };

/** A repository's own ramp: its background's hue at the dark end, turning the short way to its accent's at the light end,
 *  or one hue throughout with no accent. */
export function projectStopsOf({ background, accent }: ProjectColors): HeatStops {
  const from = lchOf(rgbOf(background));
  const to = accent ? lchOf(rgbOf(accent)) : from;
  const chromaOf = (c: number) => (c < CHROMA.gray ? c : Math.min(CHROMA.max, Math.max(CHROMA.min, c)));
  // A gray has no hue of its own, so it takes the other's.
  const [h0, h1] = [from[1] < CHROMA.gray ? to[2] : from[2], to[1] < CHROMA.gray ? from[2] : to[2]];
  const turn = ((h1 - h0 + 540) % 360) - 180;
  const [c0, c1] = [chromaOf(from[1]), chromaOf(to[1])];
  return PROJECT_LIGHTNESS.map((l, k) => {
    const t = k / (STOPS - 1);
    return oklch([l, (c0 + (c1 - c0) * t) * PROJECT_CHROMA[k]!, (h0 + turn * t + 360) % 360]);
  }) as unknown as HeatStops;
}

/** The scheme's stops; null for `thermal`, which the theme's CSS holds. `project`'s are `projectRamp.ts`'s to give. */
export function heatStopsOf(scheme: Exclude<HeatScheme, 'project'>): HeatStops | null {
  if (scheme === 'thermal') return null;
  const ramp = HEAT_RAMPS[scheme].map(rgbOf);
  return Array.from({ length: STOPS }, (_, k) => {
    const at = (k / (STOPS - 1)) * (ramp.length - 1);
    const lo = Math.floor(at);
    const hi = Math.min(lo + 1, ramp.length - 1);
    const t = at - lo;
    return oklch(lchOf(ramp[lo]!.map((v, i) => v + (ramp[hi]![i]! - v) * t) as [number, number, number]));
  }) as unknown as HeatStops;
}

const THERMAL = Array.from({ length: STOPS }, (_, k) => `var(--audit-depth-${k})`);
/** The root's copy of the repository's ramp (`setProjectColors`), thermal where it has none. */
const PROJECT = THERMAL.map((thermal, k) => `var(--audit-project-${k}, ${thermal})`);

/** Each scheme's stops, as the prefs' dropdowns draw them. */
export const SCHEME_RAMPS = Object.fromEntries(
  HEAT_SCHEMES.map((scheme) => [scheme, scheme === 'project' ? PROJECT : heatStopsOf(scheme) ?? THERMAL]),
) as unknown as Record<HeatScheme, readonly string[]>;

/** The stops a metric is drawn along: its scheme's own (`useSchemeStops`), or `themed` for a scheme with none,
 *  reversed when `invert` (the map's "invert ramp"). */
export const metricStopsFor = (stops: HeatStops | null, themed: HeatStops, invert: boolean): HeatStops => {
  const depth = stops ?? themed;
  return invert ? ([...depth].reverse() as unknown as HeatStops) : depth;
};
