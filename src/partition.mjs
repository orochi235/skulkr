/**
 * Splits the project's source into audit areas of at most `partition.maxFiles` files (and, when it is set,
 * `partition.maxLines` lines), by directory. An area's id
 * is its directory's path (through the config's `areaId`), so regenerating keeps the id of every directory whose
 * shape did not change.
 *
 *   skulkr partition [--ref <commit>]   # writes <record.dir>/partition.json
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { groupByImports, importsAt, namesOf } from './partitionGroups.mjs';

const tree = () => ({ files: [], dirs: new Map(), count: 0, lines: 0 });

const build = (cfg, paths, linesOf) => {
  const roots = new Map();
  for (const path of paths) {
    const root = path.match(cfg.partition.rootRe)[1];
    if (!roots.has(root)) roots.set(root, tree());
    const lines = linesOf(path);
    let node = roots.get(root);
    node.count++;
    node.lines += lines;
    const parts = path.slice(root.length + 1).split('/');
    for (const part of parts.slice(0, -1)) {
      if (!node.dirs.has(part)) node.dirs.set(part, tree());
      node = node.dirs.get(part);
      node.count++;
      node.lines += lines;
    }
    node.files.push(path);
  }
  return roots;
};

const allFiles = (node) => [...node.files, ...[...node.dirs.values()].flatMap(allFiles)];

const fits = (p, files, lines) => files <= p.maxFiles && !(lines > p.maxLines);

/** Whether a directory or a run of files stays one area: within `partition.tolerance` times either cap, so a change
 *  that adds a few lines or a file does not cut it in two (as scour's subareas, `saturate.subareas.tolerance`). */
const staysWhole = (p, files, lines) => fits({ ...p, maxFiles: p.maxFiles * p.tolerance, maxLines: p.maxLines && p.maxLines * p.tolerance }, files, lines);

const chunk = (p, id, files, linesOf, imports, taken) => {
  const total = files.reduce((s, f) => s + linesOf(f), 0);
  if (staysWhole(p, files.length, total)) return [{ id, files }];
  if (imports) {
    const parts = groupByImports(files, p, linesOf, imports);
    const names = namesOf(parts, linesOf, imports, taken);
    return parts.map((f, i) => ({ id: `${id}.${names[i]}`, files: f }));
  }
  const parts = Math.max(Math.ceil(files.length / p.maxFiles), p.maxLines ? Math.ceil(total / p.maxLines) : 1);
  if (!p.maxLines) {
    const size = Math.ceil(files.length / parts);
    return Array.from({ length: parts }, (_, i) => ({ id: `${id}.part${i + 1}`, files: files.slice(i * size, (i + 1) * size) }));
  }
  // Fill parts in path order toward an even share of the lines; a file longer than `maxLines` is a part alone.
  const target = total / parts;
  const cut = [];
  let part = [];
  let partLines = 0;
  const flush = () => {
    cut.push(part);
    part = [];
    partLines = 0;
  };
  for (const file of files) {
    const n = linesOf(file);
    if (part.length > 0 && partLines + n > p.maxLines) flush();
    part.push(file);
    partLines += n;
    if (part.length >= p.maxFiles || partLines >= target) flush();
  }
  if (part.length > 0) flush();
  return cut.map((f, i) => ({ id: `${id}.part${i + 1}`, files: f }));
};

const split = (p, dir, node, linesOf, imports) => {
  if (staysWhole(p, node.count, node.lines)) return [{ id: p.areaId(dir), files: allFiles(node).sort() }];
  const own = [...node.files];
  const areas = [];
  for (const [name, child] of [...node.dirs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (child.count < p.minFiles) own.push(...allFiles(child));
    else areas.push(...split(p, `${dir}/${name}`, child, linesOf, imports));
  }
  const taken = new Set(areas.map((a) => a.id.slice(p.areaId(dir).length + 1).split('.')[0]));
  return own.length > 0 ? [...chunk(p, p.areaId(dir), own.sort(), linesOf, imports, taken), ...areas] : areas;
};

/** The areas `paths` (repo-relative, any order) fall into, sorted by id; `lines` maps a path to its line count, which
 *  only `partition.maxLines` reads, and `imports` each path to those it imports, which only `chunkBy: 'imports'` reads. */
export const partition = (cfg, paths, lines = new Map(), imports = /** @type {Map<string, Set<string>> | undefined} */ (undefined)) => {
  const linesOf = (path) => lines.get(path) ?? 0;
  const roots = build(cfg, [...new Set(paths)].filter(cfg.partition.isSource).sort(), linesOf);
  const areas = [...roots].flatMap(([dir, node]) => split(cfg.partition, dir, node, linesOf, cfg.partition.chunkBy === 'imports' ? imports ?? new Map() : undefined)).sort((a, b) => (a.id < b.id ? -1 : 1));
  const twice = areas.filter((a, i) => i > 0 && areas[i - 1].id === a.id).map((a) => a.id);
  if (twice.length > 0) throw new Error(`partition.areaId names two directories ${[...new Set(twice)].join(', ')}: each area needs its own id`);
  return areas;
};

export const partitionAt = (cfg, root, ref = 'HEAD') => {
  const spec = cfg.partition.pathspec;
  const out = execFileSync('git', ['ls-tree', '-r', '--name-only', '-z', ref, ...(spec.length ? ['--', ...spec] : [])], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const paths = out.split('\0').filter(Boolean);
  const sources = cfg.partition.chunkBy === 'imports' ? paths.filter(cfg.partition.isSource) : [];
  return partition(cfg, paths, cfg.partition.maxLines ? linesAt(root, ref, spec) : undefined, sources.length ? importsAt(root, ref, sources, cfg.partition.aliases) : undefined);
};

/** Each file's line count at `ref`, from `git grep -c` (which leaves out empty files). */
const linesAt = (root, ref, spec) => {
  const out = execFileSync('git', ['grep', '-c', '-I', '-e', '', ref, '--', ...(spec.length ? spec : ['.'])], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const lines = new Map();
  for (const row of out.split('\n')) {
    const at = row.lastIndexOf(':');
    if (at > 0) lines.set(row.slice(ref.length + 1, at), Number(row.slice(at + 1)));
  }
  return lines;
};

export const writePartition = (cfg, root, areas) => {
  const at = join(root, cfg.partition.path);
  mkdirSync(dirname(at), { recursive: true });
  writeFileSync(at, `${JSON.stringify(areas, null, 1)}\n`);
  return at;
};

/** Whether `path` is committed in the repository at `root`. */
const isTracked = (root, path) => {
  try {
    execFileSync('git', ['-C', root, 'ls-files', '--error-unmatch', '--', path], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** `skulkr partition`: writes the partition file at `ref` while a project adopts skulkr; once it is committed, says what
 *  it would write and leaves it, unless `--write`: `root` is the project's main checkout, where a stray change stalls
 *  a landing's fast-forward, and each round's record rewrites the file in its batch. */
export const partitionCommand = (cfg, root, argv) => {
  const refAt = argv.indexOf('--ref');
  const areas = partitionAt(cfg, root, refAt < 0 ? 'HEAD' : argv[refAt + 1]);
  const write = argv.includes('--write') || !isTracked(root, cfg.partition.path);
  const at = write ? writePartition(cfg, root, areas) : join(root, cfg.partition.path);
  const sizes = areas.map((a) => a.files.length);
  console.log(`partition: ${areas.length} areas, ${sizes.reduce((s, n) => s + n, 0)} files, ${Math.min(...sizes)}–${Math.max(...sizes)} per area ${write ? `→ ${at}` : `(not written: ${at} is committed, and each round's record rewrites it; --write to write it anyway)`}`);
};
