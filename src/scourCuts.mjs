/**
 * Pinned cuts (docs/scour.md "Subareas"): an area's cut into parts, fixed in `<state>/scour/cuts.json` once one of its
 * parts starts a ledger, so later commits (a fix's included) never move files between parts.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scourStateDirOf } from './scourPaths.mjs';

const cutsFileOf = (cfg) => join(scourStateDirOf(cfg), 'cuts.json');

/** Each pinned area's cut, `{ [area]: files[][] }`, a run per part in part order; `{}` with none. */
export const pinnedCutsOf = (cfg) => {
  try {
    const cuts = JSON.parse(readFileSync(cutsFileOf(cfg), 'utf8'));
    return cuts && typeof cuts === 'object' ? cuts : {};
  } catch { return {}; }
};

/** Pins `area`'s cut as `runs` unless it is pinned already, through a rename so a reader never sees half the file. */
export const pinCut = (cfg, area, runs) => {
  const cuts = pinnedCutsOf(cfg);
  if (cuts[area]) return;
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const tmp = `${cutsFileOf(cfg)}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify({ ...cuts, [area]: runs }, null, 1)}\n`);
  renameSync(tmp, cutsFileOf(cfg));
};

/**
 * `pinned` laid over the area's `files` now (in path order): each part keeps the files it was cut with that are still
 * there, and a file new to the area joins the part holding the file before it in path order, else the first part.
 * Every part is kept, even emptied, so part numbers never shift.
 */
export const pinnedRunsOf = (files, pinned) => {
  const partOf = new Map(pinned.flatMap((run, i) => run.map((f) => [f, i])));
  const runs = pinned.map(() => []);
  let last = 0;
  for (const f of files) {
    const i = partOf.get(f) ?? last;
    runs[i].push(f);
    last = i;
  }
  return runs;
};
