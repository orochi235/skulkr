/** An area's priority as the dashboard reads and sets it: the CLI's tiers (`src/tiers.mjs`, README "Tiers"). */

/** What the tier route sets: a priority, 1 highest, or `off` to ignore an area and `on` to take that back, either
 *  keeping its priority. */
export type TierLevel = '1' | '2' | '3' | '4' | '5' | 'off' | 'on';

export const PRIORITIES = [1, 2, 3, 4, 5] as const;
export const DEFAULT_PRIORITY = 3;

/** The words levels had before priorities (2026-12-06), as an older listing may still give them. */
const FORMER: Readonly<Record<string, number>> = { pin: 1, normal: 3, low: 5 };

/** Whether a listed level (`off`, or `off` and a priority, as `listedIn` in `src/tiers.mjs` gives it) ignores its area. */
export const ignoredBy = (level: string | undefined): boolean => level === 'off' || (level?.startsWith('off ') ?? false);

/** The priority a listed level gives, ignored or not; the default for none. */
export const priorityOf = (level: string | undefined): number => {
  const word = level === undefined || level === 'off' ? undefined : ignoredBy(level) ? level.slice(4) : level;
  if (word === undefined) return DEFAULT_PRIORITY;
  const n = FORMER[word] ?? Number(word);
  return PRIORITIES.includes(n as 1) ? n : DEFAULT_PRIORITY;
};

/** What each priority does beyond ordering, for the slider's spoken value and title. */
export const priorityText = (p: number): string =>
  p === 1 ? 'priority 1: first, and in every round until it settles'
  : p === 5 ? 'priority 5: last, and its delves stop at the minimum passes'
  : `priority ${p}${p === DEFAULT_PRIORITY ? ', the default' : ''}`;

/** The tiers key holding the cutoff (`CUTOFF` in `src/tiers.mjs`): areas past its priority are ignored. */
export const CUTOFF_KEY = '*';

/** The cutoff a listing's tiers give: the lowest priority still run, 5 for every one. */
export const cutoffOf = (tiers: Readonly<Record<string, string>> | null): number => {
  const n = Number(tiers?.[CUTOFF_KEY]);
  return PRIORITIES.includes(n as 1) ? n : 5;
};

/** What a cutoff runs, for its slider's spoken value and title. */
export const cutoffText = (p: number): string =>
  p === 5 ? 'every priority runs' : `priorities 1 to ${p} run; ${p + 1 === 5 ? '5 is' : `${p + 1} to 5 are`} ignored`;
