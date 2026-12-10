/** A fix run's areas taken together wherever runs are listed: one live row or card per run, not per area. */

/** `items` grouped by the fix run each is in (`runOf`), each group in the order given and the groups in the order their
 *  runs first appear; an item in no run is a group of its own. */
export const runGroupsOf = <T>(items: readonly T[], runOf: (item: T) => number | null | undefined): T[][] => {
  const groups = new Map<unknown, T[]>();
  for (const item of items) {
    const run = runOf(item);
    const key = run ?? { item };
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
};

/** The dotted segments every one of `ids` opens with, as `a.b.`, leaving each at least its last segment; '' for fewer than two. */
export const sharedPrefixOf = (ids: readonly string[]): string => {
  if (ids.length < 2) return '';
  const split = ids.map((id) => id.split('.'));
  const most = Math.min(...split.map((p) => p.length)) - 1;
  let n = 0;
  while (n < most && split.every((p) => p[n] === split[0]![n])) n++;
  return n ? `${split[0]!.slice(0, n).join('.')}.` : '';
};
