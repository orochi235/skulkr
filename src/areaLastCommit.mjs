/**
 * When a commit on `main` last touched each ledger's files, for the Scope & effort facts on the Scour page. Cached in
 * `<state>/scour/last-commits.json` against `main`'s tip, holding only the areas last asked about; a moved `main` is
 * read from the old tip forward, so only a first build walks the whole history.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitIn } from './batch.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

/** Past this many uncached areas, one walk of the history beats a `git log` per area (about 80 ms each on weasel). */
const WALK_PAST = 20;

/** `git log --name-only` output as commits, newest first: `{ at, paths }`. */
const commitsIn = (log) => log.split('\0').filter((c) => c.trim()).map((c) => {
  const [at, ...paths] = c.split('\n').map((l) => l.trim()).filter(Boolean);
  return { at, paths };
});

/** Each area's newest commit in `commits` (newest first) touching its files, for the areas `ids` names. */
const newestIn = (commits, areas, ids) => {
  const byPath = new Map();
  for (const a of areas) if (ids.has(a.id)) for (const f of a.files) byPath.set(f, [...(byPath.get(f) ?? []), a.id]);
  const out = {};
  for (const { at, paths } of commits) {
    for (const p of paths) for (const id of byPath.get(p) ?? []) out[id] ??= at;
    if (Object.keys(out).length === ids.size) break;
  }
  return out;
};

/**
 * The ISO time of the newest commit on `cfg.git.main` under `root` touching each of `areas` (`{ id, files }`), by id;
 * null for an area none touched; empty when git cannot answer.
 */
export const lastCommitsFor = (cfg, root, areas) => {
  if (!root || areas.length === 0) return {};
  const git = gitIn(root);
  let main;
  try { main = git('rev-parse', cfg.git.main); } catch { return {}; }
  const file = join(scourStateDirOf(cfg), 'last-commits.json');
  let cache = { main: null, at: {} };
  try { cache = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const log = (...range) => commitsIn(git('log', '--name-only', '--format=%x00%cI', ...range));
  let at = { ...cache.at };
  if (cache.main && cache.main !== main) {
    let ahead = true;
    try { git('merge-base', '--is-ancestor', cache.main, main); } catch { ahead = false; }
    at = ahead ? { ...at, ...newestIn(log(`${cache.main}..${main}`), areas, new Set(areas.map((a) => a.id))) } : {};
  }
  const missing = areas.filter((a) => !(a.id in at) && a.files.length);
  if (missing.length > WALK_PAST) Object.assign(at, newestIn(log(main), areas, new Set(missing.map((a) => a.id))));
  else for (const a of missing) {
    at[a.id] = git('log', '-1', '--format=%cI', main, '--', ...a.files) || null;
  }
  // An area no commit on `main` touches (its files since renamed away) is cached as null, so it is not looked up again.
  for (const a of missing) at[a.id] ??= null;
  const kept = Object.fromEntries(areas.filter((a) => a.id in at).map((a) => [a.id, at[a.id]]));
  if (cache.main !== main || JSON.stringify(kept) !== JSON.stringify(cache.at)) {
    try {
      if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify({ main, at: kept })}\n`);
    } catch { /* read-only state: answer anyway */ }
  }
  return kept;
};
