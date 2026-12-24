/**
 * `skulkr beside`: each tracked source file that stands beside a folder of its own name (`gpu.ts` beside `gpu/`). The
 * partition cuts areas by directory, so it can read the two halves of such a module in different areas. Reports;
 * moves nothing. It needs no config, since a project looks for these before it has one.
 */
import { execFileSync } from 'node:child_process';
import { basename, dirname, extname } from 'node:path';
import { SOURCE } from './init.mjs';
import { partitionAt } from './partition.mjs';

/** The file each language reads a folder's module from. */
const INDEX = /^(?:index\.[^.]+|mod\.rs|__init__\.py)$/;

/** @typedef {{ file: string, folder: string, holds: string[], index: string | null }} Pair */

/** The pairs among `files`, the repository's tracked paths, by path. `holds` is the folder's source files, at any
 *  depth: a folder with none is no module. `alsoSource` says which files the project's config adds.
 *  @returns {Pair[]} */
export const besideFolder = (files, alsoSource = (/** @type {string} */ _path) => false) => {
  const source = files.filter((f) => SOURCE.includes(extname(f).slice(1)) || alsoSource(f)).sort();
  const holds = new Map();
  for (const f of source)
    for (let dir = dirname(f); dir !== '.'; dir = dirname(dir)) {
      if (!holds.has(dir)) holds.set(dir, []);
      holds.get(dir).push(f);
    }
  return source.flatMap((file) => {
    const folder = file.slice(0, -extname(file).length);
    const held = holds.get(folder);
    if (!held) return [];
    return [{ file, folder, holds: held, index: held.find((f) => dirname(f) === folder && INDEX.test(basename(f))) ?? null }];
  });
};

/** One pair as a line, with the areas that read its halves where `areas` are given. */
export const pairLine = (/** @type {Pair} */ { file, folder, holds, index }, areas = /** @type {{ id: string, files: string[] }[] | null} */ (null)) => {
  const line = `${file} beside ${folder}/ (${holds.length} source ${holds.length === 1 ? 'file' : 'files'}, ${index ? `has ${basename(index)}` : 'no index'})`;
  if (!areas) return line;
  const reading = (paths) => areas.filter((a) => paths.some((p) => a.files.includes(p))).map((a) => a.id);
  const [own, inside] = [reading([file]), reading(holds)];
  const all = new Set([...own, ...inside]);
  if (all.size === 0) return `${line}: in no area`;
  if (all.size === 1 && own.length && inside.length) return `${line}: in one area, ${own[0]}`;
  return `${line}: split, the file in ${own.join(', ') || 'no area'}, the folder in ${inside.join(', ') || 'no area'}`;
};

/** What `skulkr beside` prints for the repository holding `cwd`, with areas where the project has a config, `cfg`. */
export const besideLines = (cwd = process.cwd(), cfg = /** @type {any} */ (null)) => {
  const git = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  const top = git(['rev-parse', '--show-toplevel']).trim();
  const files = git(['-C', top, 'ls-files', '-z']).split('\0').filter(Boolean);
  const pairs = besideFolder(files, cfg?.partition.isSource);
  if (pairs.length === 0) return ['no source file beside a folder of its name'];
  const areas = cfg ? partitionAt(cfg, top) : null;
  return pairs.map((p) => pairLine(p, areas));
};
