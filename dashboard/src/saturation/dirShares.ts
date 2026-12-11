import type { SplitMove } from './saturation.types';

/** One directory's share: its files, and their lines where every one's is known. */
export interface DirShare { readonly dir: string; readonly files: number; readonly lines: number | null }

/** The directory every path in `paths` sits under, with its trailing `/`; '' where they share none. */
export const commonDirOf = (paths: readonly string[]): string => {
  if (!paths.length) return '';
  const parts = paths.map((p) => p.split('/').slice(0, -1));
  const first = parts[0]!;
  let n = 0;
  while (n < first.length && parts.every((p) => p[n] === first[n])) n += 1;
  return n ? `${first.slice(0, n).join('/')}/` : '';
};

/** `files` rolled up by directory under `base` (`./` for a file directly in it), sorted by directory. */
export const dirSharesOf = (files: readonly string[], fileLines: Readonly<Record<string, number>> | undefined, base: string): DirShare[] => {
  const by = new Map<string, { files: number; lines: number | null }>();
  for (const f of files) {
    const rest = f.slice(base.length);
    const cut = rest.lastIndexOf('/');
    const dir = cut < 0 ? './' : `${rest.slice(0, cut)}/`;
    const at = by.get(dir) ?? { files: 0, lines: 0 };
    const n = fileLines?.[f];
    by.set(dir, { files: at.files + 1, lines: at.lines === null || n === undefined ? null : at.lines + n });
  }
  return [...by].map(([dir, v]) => ({ dir, ...v })).sort((a, b) => a.dir.localeCompare(b.dir));
};

/** A split's or carry's files by directory, before (every moved file, together) and after (each part's), under the
 *  directory they all share; null where no move recorded its files. */
export const splitDirsOf = (moves: readonly SplitMove[]) => {
  const all = moves.flatMap((m) => m.files ?? []);
  if (!all.length) return null;
  const base = commonDirOf(all);
  const lines = Object.assign({}, ...moves.map((m) => m.fileLines ?? {})) as Record<string, number>;
  const known = moves.every((m) => !m.files?.length || m.fileLines);
  return {
    base,
    before: dirSharesOf(all, known ? lines : undefined, base),
    after: moves.filter((m) => m.files?.length).map((m) => ({ to: m.to, dirs: dirSharesOf(m.files!, m.fileLines, base) })),
  };
};
