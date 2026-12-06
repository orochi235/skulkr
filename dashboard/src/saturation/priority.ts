/** An area's priority as the dashboard reads and sets it: the CLI's tiers (`src/tiers.mjs`, README "Tiers"). */

/** What the tier route sets: a priority, 1 highest, or `off`. */
export type TierLevel = '1' | '2' | '3' | '4' | '5' | 'off';

export const PRIORITIES = [1, 2, 3, 4, 5] as const;
export const DEFAULT_PRIORITY = 3;

/** The words levels had before priorities (2026-12-06), as an older listing may still give them. */
const FORMER: Readonly<Record<string, number>> = { pin: 1, normal: 3, low: 5 };

/** The priority a listed level gives, the default for none; null for `off`. */
export const priorityOf = (level: string | undefined): number | null => {
  if (level === 'off') return null;
  if (level === undefined) return DEFAULT_PRIORITY;
  const n = FORMER[level] ?? Number(level);
  return PRIORITIES.includes(n as 1) ? n : DEFAULT_PRIORITY;
};

/** What each priority does beyond ordering, for the slider's spoken value and title. */
export const priorityText = (p: number): string =>
  p === 1 ? 'priority 1: first, and in every round until it settles'
  : p === 5 ? 'priority 5: last, and its delves stop at the minimum passes'
  : `priority ${p}${p === DEFAULT_PRIORITY ? ', the default' : ''}`;
