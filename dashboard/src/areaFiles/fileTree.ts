/** One row of an area's file tree: a file, by its repository path, or a directory, by its path and a trailing slash. */
export interface FileTreeNode {
  readonly id: string;
  /** The path below its parent row; a directory holding only one directory takes that one's name too (`a/b/`). */
  readonly name: string;
  /** A file's lines, a directory's summed over what it holds; null for a file the listing did not count. */
  readonly lines: number | null;
  readonly children?: readonly FileTreeNode[];
}

type Dir = { dirs: Map<string, Dir>; files: string[] };

/** `files`, repository paths, as a tree below `dir` (their shared directory, trailing slash, or ''): directories first,
 *  then files, each by name. */
export function fileTreeOf(files: readonly string[], lines: Readonly<Record<string, number>>, dir: string): FileTreeNode[] {
  const root: Dir = { dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.slice(dir.length).split('/');
    let at = root;
    for (const p of parts.slice(0, -1)) {
      if (!at.dirs.has(p)) at.dirs.set(p, { dirs: new Map(), files: [] });
      at = at.dirs.get(p)!;
    }
    at.files.push(f);
  }
  const nodesOf = (d: Dir, path: string): FileTreeNode[] => [
    ...[...d.dirs].sort(([a], [b]) => a.localeCompare(b)).map(([name, sub]) => {
      let label = `${name}/`;
      let at = sub;
      while (at.files.length === 0 && at.dirs.size === 1) {
        const [[next, deeper]] = [...at.dirs] as [[string, Dir]];
        label += `${next}/`;
        at = deeper;
      }
      const id = path + label;
      const children = nodesOf(at, id);
      return { id, name: label, lines: children.reduce((n, c) => n + (c.lines ?? 0), 0), children };
    }),
    ...[...d.files].sort((a, b) => a.localeCompare(b)).map((f) => ({ id: f, name: f.slice(f.lastIndexOf('/') + 1), lines: lines[f] ?? null })),
  ];
  return nodesOf(root, dir);
}
