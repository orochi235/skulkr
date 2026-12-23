/** One scour area as `skulkr scour areas --json` prints it. */
interface ListedArea { readonly id: string; readonly parent?: string; readonly files: readonly string[]; readonly fileLines?: Readonly<Record<string, number>>; readonly fileCode?: Readonly<Record<string, number>> }

/** An area's files in path order, with the lines of code each holds where the listing counted them (every line, from a
 *  skulkr older than that count). */
export interface AreaFiles { readonly files: string[]; readonly lines: Record<string, number> }

/** Area `id`'s files in a `scour areas --json` listing: its own, or, for a partition area cut into subareas, its parts'
 *  together, in path order; null when the listing has no such area. */
export function areaFilesIn(listing: { readonly areas: readonly ListedArea[] }, id: string): AreaFiles | null {
  const own = listing.areas.find((a) => a.id === id);
  const parts = own ? [own] : listing.areas.filter((a) => a.parent === id);
  if (!parts.length) return null;
  const files = parts.flatMap((a) => a.files);
  if (!own) files.sort();
  return { files, lines: Object.assign({}, ...parts.map((a) => a.fileCode ?? a.fileLines ?? {})) };
}

/**
 * Each tenant's area files, from one `scour areas --json` run kept until the map's `head` moves: the run counts every
 * file's lines to cut subareas, and takes seconds on a large project, so hovering a second area asks nothing again.
 */
export function createAreaFiles(run: (args: readonly string[]) => Promise<string>) {
  const kept = new Map<string, { head: string; listing: Promise<{ areas: ListedArea[] }> }>();
  return async (args: readonly string[], head: string, id: string): Promise<AreaFiles | null> => {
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
