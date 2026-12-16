import { dateOf, UNCATEGORIZED, type CorpusRow, type TimelineMode } from './corpus';

/** The most lines the timeline draws: the categories with the most defects, each its own hue, and the rest as one
 *  `OTHER` line, as the categorical palette has eight hues. */
export const MOST_LINES = 8;

/** The line the categories past the first few fold into: not `other`, which is a category of the taxonomy. */
export const OTHER = 'the rest';

/**
 * The categories the timeline gives a line of their own, in color order: the most numerous in `rows` (the picked
 * areas' whole corpus, so a facet's choice never repaints a line), `UNCATEGORIZED` among them only while it is one of
 * those. Where more categories than `MOST_LINES` are on hand, the last hue goes to `OTHER`.
 */
export const lineKeysOf = (rows: readonly CorpusRow[]): string[] => {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  return ranked.length <= MOST_LINES ? ranked : [...ranked.slice(0, MOST_LINES - 1), OTHER];
};

/** The line `category` is drawn on, given the lines `keys`. */
export const lineOf = (category: string, keys: readonly string[]): string => (keys.includes(category) ? category : OTHER);

/** One line of the timeline: its category (or `OTHER`), and the cumulative count after each dated row, in time order. */
export interface TimelineLine {
  readonly key: string;
  readonly steps: readonly { readonly at: number; readonly count: number }[];
}

/** The timeline of `rows` by `mode`'s date: a cumulative line per key of `keys` holding any dated row, the span the
 *  dated rows cover, and how many rows that should have such a date had none (for closings, only closed rows not moved to another area should). */
export interface Timeline {
  readonly lines: readonly TimelineLine[];
  readonly from: number | null;
  readonly to: number | null;
  readonly undated: number;
}

export const timelineOf = (rows: readonly CorpusRow[], mode: TimelineMode, keys: readonly string[]): Timeline => {
  const dated = rows.flatMap((r) => {
    const at = dateOf(r, mode);
    return at === null ? [] : [{ at, key: lineOf(r.category, keys) }];
  }).sort((a, b) => a.at - b.at);
  const by = new Map<string, { at: number; count: number }[]>();
  for (const d of dated) {
    const steps = by.get(d.key) ?? [];
    const last = steps.at(-1);
    // Rows dated the same instant are one step.
    if (last?.at === d.at) last.count++;
    else steps.push({ at: d.at, count: (last?.count ?? 0) + 1 });
    by.set(d.key, steps);
  }
  return {
    lines: keys.filter((k) => by.has(k)).map((key) => ({ key, steps: by.get(key)! })),
    from: dated[0]?.at ?? null,
    to: dated.at(-1)?.at ?? null,
    undated: (mode === 'closed' ? rows.filter((r) => r.state === 'closed' && r.reason !== 'moved').length : rows.length) - dated.length,
  };
};

/** A line's cumulative count at time `at`: its last step at or before it, 0 before its first. */
export const countAt = (line: TimelineLine, at: number): number => {
  let lo = 0;
  let hi = line.steps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (line.steps[mid]!.at <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo === 0 ? 0 : line.steps[lo - 1]!.count;
};

/** Whether `key` is a line of no one category: `OTHER`, or defects not yet categorized. */
export const isNeutral = (key: string): boolean => key === OTHER || key === UNCATEGORIZED;
