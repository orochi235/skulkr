/** How long a live delve's passes take: the time between one pass landing in its ledger and the next, the first counted
 *  from when the delve took the area, so passes run side by side share the time they took together. */
import type { SaturationPass } from './saturation.types';

/** The median of `xs`, null for none. */
const medianOf = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** Minutes each pass landed after the one before, for the passes landed since `since` (ISO), in order. */
export const passMinutesOf = (passes: readonly Pick<SaturationPass, 'at'>[], since: string): number[] => {
  const start = Date.parse(since);
  if (!Number.isFinite(start)) return [];
  const at = passes.map((p) => (p.at ? Date.parse(p.at) : NaN)).filter((t) => Number.isFinite(t) && t >= start).sort((a, b) => a - b);
  return at.map((t, i) => (t - (i ? at[i - 1]! : start)) / 60_000);
};

/** The median of `passMinutesOf`, null before any pass lands. */
export const medianPassMinutesOf = (passes: readonly Pick<SaturationPass, 'at'>[], since: string): number | null => medianOf(passMinutesOf(passes, since));

/** The first pass a delve that took the area at `since` (ISO) ran: the first of `passes` landed since then, else the one
 *  after `done`, the pass it has under way. */
export const firstPassSinceOf = (passes: readonly Pick<SaturationPass, 'n' | 'at'>[], since: string, done: number): number => {
  const start = Date.parse(since);
  const first = Number.isFinite(start) ? passes.find((p) => p.at && Date.parse(p.at) >= start) : undefined;
  return first?.n ?? done + 1;
};
