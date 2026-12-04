/** One scour area as `skulkr scour areas --json` prints it. */
interface ListedArea { readonly id: string; readonly parent?: string; readonly files: readonly string[] }

/** Area `id`'s files in a `scour areas --json` listing: its own, or, for a partition area cut into subareas, its parts'
 *  together, in path order; null when the listing has no such area. */
export function areaFilesIn(listing: { readonly areas: readonly ListedArea[] }, id: string): string[] | null {
  const own = listing.areas.find((a) => a.id === id);
  if (own) return [...own.files];
  const parts = listing.areas.filter((a) => a.parent === id);
  return parts.length ? parts.flatMap((a) => a.files).sort() : null;
}

/**
 * Each tenant's area files, from one `scour areas --json` run kept until the map's `head` moves: the run counts every
 * file's lines to cut subareas, and takes seconds on a large project, so hovering a second area asks nothing again.
 */
export function createAreaFiles(run: (args: readonly string[]) => Promise<string>) {
  const kept = new Map<string, { head: string; listing: Promise<{ areas: ListedArea[] }> }>();
  return async (args: readonly string[], head: string, id: string): Promise<string[] | null> => {
    const key = args.join('\n');
    let entry = kept.get(key);
    if (entry?.head !== head) {
      const listing = run(args).then((text) => JSON.parse(text) as { areas: ListedArea[] });
      entry = { head, listing };
      kept.set(key, entry);
      // A failed run is asked again next time, not kept.
      listing.catch(() => { if (kept.get(key) === entry) kept.delete(key); });
    }
    return areaFilesIn(await entry.listing, id);
  };
}
