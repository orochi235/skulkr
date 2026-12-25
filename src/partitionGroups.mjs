/**
 * Cuts a directory's files into parts by what they import, for `partition.chunkBy: 'imports'`: files that import each
 * other share a part, so an area reads as one piece of work rather than a run of names.
 */
import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';

const SPEC = /\b(?:from|import)\s*\(?\s*['"]([^'"?]+)/g;

/**
 * Each source file's imports at `ref` that name another of `paths`, as a map of path → set of paths: the relative ones,
 * and those opening with a prefix in `aliases`, which maps it to a repository path (`{ '@/': 'src/' }`).
 */
export const importsAt = (root, ref, paths, aliases = {}) => {
  const known = new Set(paths);
  const baseOf = (path, spec) => {
    if (/^\.{1,2}\//.test(spec)) return posix.join(posix.dirname(path), spec);
    const prefix = Object.keys(aliases).find((a) => spec.startsWith(a));
    return prefix === undefined ? undefined : posix.join(aliases[prefix], spec.slice(prefix.length));
  };
  const out = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: paths.map((p) => `${ref}:${p}`).join('\n') + '\n',
    maxBuffer: 1 << 30,
  });
  const imports = new Map();
  let at = 0;
  for (const path of paths) {
    const nl = out.indexOf(10, at);
    const size = Number(out.subarray(at, nl).toString().split(' ')[2]);
    const text = out.subarray(nl + 1, nl + 1 + size).toString('utf8');
    at = nl + 1 + size + 1;
    const to = new Set();
    for (const [, spec] of text.matchAll(SPEC)) {
      const base = baseOf(path, spec);
      if (base === undefined) continue;
      const stem = base.replace(/\.(js|mjs|cjs|jsx)$/, '');
      const hit = [base, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((c) => known.has(c));
      if (hit && hit !== path) to.add(hit);
    }
    imports.set(path, to);
  }
  return imports;
};

/**
 * `files` (sorted) cut into parts of at most `maxFiles` files and `maxLines` lines, grouping files that import each
 * other: clusters merge by average linkage while the merge fits, then are packed into as few parts as fit.
 */
export const groupByImports = (files, { maxFiles, maxLines = Infinity }, linesOf, imports) => {
  const index = new Map(files.map((f, i) => [f, i]));
  const weight = files.map(() => new Map());
  for (const f of files)
    for (const t of imports.get(f) ?? []) {
      const a = index.get(f);
      const b = index.get(t);
      if (b === undefined) continue;
      weight[a].set(b, (weight[a].get(b) ?? 0) + 1);
      weight[b].set(a, (weight[b].get(a) ?? 0) + 1);
    }
  let clusters = files.map((f, i) => ({ members: [i], lines: linesOf(f) }));
  const link = (x, y) => {
    let w = 0;
    for (const a of x.members) for (const b of y.members) w += weight[a].get(b) ?? 0;
    return w / (x.members.length * y.members.length);
  };
  const fits = (x, y) => x.members.length + y.members.length <= maxFiles && x.lines + y.lines <= maxLines;
  for (;;) {
    let best = null;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        if (!fits(clusters[i], clusters[j])) continue;
        const s = link(clusters[i], clusters[j]);
        if (s > 0 && (!best || s > best.s)) best = { i, j, s };
      }
    if (!best) break;
    const [x, y] = [clusters[best.i], clusters[best.j]];
    clusters = clusters.filter((_, k) => k !== best.i && k !== best.j);
    clusters.push({ members: [...x.members, ...y.members], lines: x.lines + y.lines });
  }
  // Clusters stay whole; they are packed into parts first-fit, largest first, so the parts are as few as the caps allow.
  const bins = [];
  for (const c of [...clusters].sort((x, y) => y.lines - x.lines || x.members[0] - y.members[0])) {
    const bin = bins.find((b) => fits(b, c));
    if (bin) {
      bin.members.push(...c.members);
      bin.lines += c.lines;
    } else bins.push({ members: [...c.members], lines: c.lines });
  }
  return bins.map((b) => b.members.sort((x, y) => x - y).map((i) => files[i])).sort((x, y) => (x[0] < y[0] ? -1 : 1));
};

/**
 * A name for each part, from its hub: the file with the most imports to and from the rest of its part, then the
 * longest. A name `taken` (a sibling directory's) or already given falls to the part's next file in that order.
 */
export const namesOf = (parts, linesOf, imports, taken = new Set()) => {
  const used = new Set(taken);
  return parts.map((files) => {
    const inPart = new Set(files);
    const ties = (f) => [...(imports.get(f) ?? [])].filter((t) => inPart.has(t)).length + files.filter((g) => imports.get(g)?.has(f)).length;
    const stem = (f) => f.split('/').at(-1).replace(/\.[^.]+$/, '');
    const ranked = [...files].sort((a, b) => ties(b) - ties(a) || linesOf(b) - linesOf(a) || (a < b ? -1 : 1));
    const name = ranked.map(stem).find((n) => !used.has(n)) ?? `part${used.size + 1}`;
    used.add(name);
    return name;
  });
};
