/**
 * A scour fix run as one id over one or more areas. A record names its areas in `areas` (`{ area, ledgerCommit, size,
 * batches, landing }` each); one written before that holds a single `area` with its `batches`, and a guided group
 * wrote one such record per member, each with `group: [{ run, area }]`, which `foldGroups` reads as the lowest member's run.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { landed } from './scourCycles.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

/**
 * An area of a run: `run` and `dir` are the run number and directory holding its record and jobs, the run's own but
 * for an old group's member, which keeps its own.
 * @typedef {{ area: string, ledgerCommit: string | null, size: number | null, batches: any[], landing: string | null, run: number, dir: string }} FixRunArea
 * @typedef {{ n: number, dir: string, guided: boolean, spot: boolean, started: string, finished: string | null, landedAt: string | null,
 *   landing: string | null, stage: string, landingSince: string | null, branch: string | null, base: string | null, areas: FixRunArea[], jobs: string[] }} FixRun
 */

/**
 * A run as callers read it: its number, directory, jobs and record, with the rest of a `FixRun` optional so a run built
 * from a record alone (a fixture) is one too; `areasOfRun` stands for a missing `areas`.
 * @typedef {Pick<FixRun, 'n' | 'dir' | 'jobs'> & Partial<Omit<FixRun, 'n' | 'dir' | 'jobs'>> & { record: any }} FixRunEntry
 */

/** The areas a record names: its `areas`, or the one `area` of an older record; none before the record exists. */
export const areasOfRecord = (record) => {
  if (!record) return [];
  const own = (a) => ({ area: a.area, ledgerCommit: a.ledgerCommit ?? null, size: a.size ?? null, batches: a.batches ?? [], landing: a.landing ?? record.landing ?? null });
  if (Array.isArray(record.areas)) return record.areas.map(own);
  return record.area ? [own(record)] : [];
};

/** The areas of `run` (`fixRunsIn`'s entry, or one built from a record), each with its `run` and `dir`. */
export const areasOfRun = (run) => run.areas ?? areasOfRecord(run.record).map((a) => ({ ...a, run: run.n, dir: run.dir }));

/** Record `record`'s own entry for area `id`, as written (an older record is its one area's entry); undefined for an
 *  area it does not hold. */
export const areaOf = (record, id) => {
  if (!record) return undefined;
  if (Array.isArray(record.areas)) return record.areas.find((a) => a.area === id);
  return !record.area || record.area === id ? record : undefined;
};

/** `record` as one record per area, each with the run's fields and its area's `area`, `ledgerCommit`, `size` and
 *  `batches`: for scripts that read a record's batches as one area's. */
export const areaRecordsOf = (record) => areasOfRecord(record)
  .map(({ landing: _, ...a }) => ({ ...record, ...a }));

/** Every batch `record` holds, over all its areas. */
export const batchesOfRecord = (record) => areasOfRecord(record).flatMap((a) => a.batches);

/** `record` with area `id`'s entry put through `edit`; `record` as it was where it holds no such area. */
export const withAreaEdited = (record, id, edit) => {
  if (Array.isArray(record.areas)) return { ...record, areas: record.areas.map((a) => (a.area === id ? edit(a) : a)) };
  return areaOf(record, id) ? edit(record) : record;
};

/** `record` with each area's batches put through `edit`; `record` itself where `edit` changes none. */
export const withBatchesEdited = (record, edit) => {
  if (!record) return record;
  const each = (a) => {
    const batches = edit(a.batches ?? []);
    return batches.length === (a.batches ?? []).length && batches.every((b, k) => b === a.batches[k]) ? a : { ...a, batches };
  };
  if (Array.isArray(record.areas)) {
    const areas = record.areas.map(each);
    return areas.every((a, k) => a === record.areas[k]) ? record : { ...record, areas };
  }
  return each(record);
};

/** The stages a run's landing writes (`setRunStage`) between `fixing` and its end, `landed` or `ended`, in order. */
export const LANDING_STAGES = ['verifying', 'boarding', 'waiting', 'combining', 'preflight', 'gate', 'repairing', 'merging'];

/** A run's stage as far as its record says: `landed` once main took it, whatever stage it stopped at (a later run's
 *  landing can carry it), else the one its landing wrote, or for a record from before stages were, `ended` once it
 *  finished, else `fixing`. */
const stageOf = (record) => (landed(record?.landing) ? 'landed' : record?.stage ?? (record?.finished ? 'ended' : 'fixing'));

/** The directory under `stateDir` holding run `n`'s record and stage: `fix-<n>`, or for an old group's member, the
 *  lowest member's that exists, as `foldGroups` folds it. */
const recordDirOf = (stateDir, n) => {
  const own = join(stateDir, `fix-${n}`);
  const group = readJson(join(own, 'record.json'))?.group;
  if (!Array.isArray(group)) return own;
  const lowest = Math.min(...group.map((g) => g.run).filter((m) => existsSync(join(stateDir, `fix-${m}`))));
  return Number.isFinite(lowest) ? join(stateDir, `fix-${lowest}`) : own;
};

/** Run `n`'s stage as its record says, `fixing` before it has one. */
export const stageOfRun = (cfg, n) => stageOf(readJson(join(recordDirOf(scourStateDirOf(cfg), n), 'record.json')));

/** Writes `stage` on run `n`'s record, and `landingSince`, when its landing began, as a landing stage follows any other
 *  or `anew` starts a landing over a dead one's stage; nothing before the run has a record. The only writer of a run's
 *  stage. */
export const setRunStage = (cfg, n, stage, { anew = false } = {}) => {
  const path = join(recordDirOf(scourStateDirOf(cfg), n), 'record.json');
  const record = readJson(path);
  if (!record) return;
  const landing = LANDING_STAGES.includes(stage);
  const since = landing && !anew && LANDING_STAGES.includes(record.stage) ? record.landingSince : landing ? new Date().toISOString() : record.landingSince;
  writeJson(path, { ...record, stage, ...(since ? { landingSince: since } : {}) }, 1);
};

/** Writes `record` as the record in run directory `dir`, keeping the stage `setRunStage` wrote there. */
export const writeRunRecord = (dir, record) => {
  const path = join(dir, 'record.json');
  const { stage: _s, landingSince: _l, ...rest } = record;
  const { stage, landingSince } = readJson(path) ?? {};
  writeJson(path, { ...rest, ...(stage ? { stage } : {}), ...(landingSince ? { landingSince } : {}) }, 1);
};

/** `runs` with each run a landing stage outlived the process landing it read as `ended`: `held(run)` says whether a live
 *  lease still holds it. */
export const withDeadLandingsEnded = (runs, held) => runs.map((r) => (LANDING_STAGES.includes(r.stage) && !held(r) ? { ...r, stage: 'ended' } : r));

/**
 * Fix run `n` in `dir`, null where `dir` is no run. Its entry carries the run's number, directory and `record` (null
 * before its first batch ends) beside the fields of a `FixRun`. `prepare` reads the record again as today's reader
 * would (`withVerdictsRead`).
 * @returns {(FixRun & { record: any }) | null}
 */
export const fixRunOf = (dir, n, prepare = (r) => r) => {
  if (!existsSync(dir)) return null;
  let record = null;
  try { record = prepare(JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8'))); } catch { /* not written yet */ }
  const jobs = existsSync(join(dir, 'jobs')) ? readdirSync(join(dir, 'jobs')) : [];
  // A run's record is written as it ends; until then its directory's birth says when it started.
  const started = record?.started ?? new Date(statSync(dir).birthtimeMs).toISOString();
  const areas = areasOfRecord(record).map((a) => ({ ...a, run: n, dir }));
  return {
    n, dir, record, jobs,
    guided: Boolean(record?.guided), spot: Boolean(record?.spot), started, finished: record?.finished ?? null,
    landedAt: record?.landedAt ?? null, landing: record?.landing ?? null, stage: stageOf(record), landingSince: record?.landingSince ?? null,
    branch: areas.flatMap((a) => a.batches).map((b) => b.branch).filter(Boolean).at(-1) ?? null, base: record?.commit ?? null,
    areas,
  };
};

/** `runs` with each old guided group's members folded into its lowest member's run, which gains their areas (in the
 *  group's order, each keeping its member's `run` and `dir`) and jobs; its `record` stays that member's own. */
const foldGroups = (runs) => {
  const byN = new Map(runs.map((r) => [r.n, r]));
  const folded = new Set();
  const out = runs.map((run) => {
    const group = run.record?.group;
    if (!Array.isArray(group) || folded.has(run.n)) return run;
    const members = group.map((g) => byN.get(g.run)).filter(Boolean);
    if (run.n !== Math.min(...members.map((m) => m.n))) return run;
    for (const m of members) if (m !== run) folded.add(m.n);
    return { ...run, areas: members.flatMap((m) => m.areas), jobs: [...new Set(members.flatMap((m) => m.jobs))] };
  });
  return out.filter((r) => !folded.has(r.n));
};

/** Every run in `dir`'s `fix-<N>` directories, oldest first, old groups folded.
 *  @returns {(FixRun & { record: any })[]} */
export const fixRunsUnder = (dir, prepare) => {
  if (!existsSync(dir)) return [];
  const runs = readdirSync(dir).flatMap((name) => {
    const n = Number(/^fix-(\d+)$/.exec(name)?.[1]);
    const run = n ? fixRunOf(join(dir, name), n, prepare) : null;
    return run ? [run] : [];
  }).sort((a, b) => a.n - b.n);
  return foldGroups(runs);
};

/** The newest run in `runs` naming `area`. */
export const runOfArea = (runs, area) => runs.filter((r) => areasOfRun(r).some((a) => a.area === area)).at(-1);

/** When run `n` in `runs` (`runNumbered`'s) started, null for a run it lacks. */
export const runStartIn = (runs, n) => { const r = runNumbered(runs, n); return r?.record?.started ?? r?.started ?? null; };

/** The run in `runs` that `n` names: run `n`, or the run an old group's member `n` folded into. */
export const runNumbered = (runs, n) => runs.find((r) => r.n === n || areasOfRun(r).some((a) => a.run === n));

/** Claims the next run number of one sequence fix runs and triage jobs share: one past the highest `fix-<N>` or
 *  `triage-<N>` in the scour state directory, its `<kind>-<N>` directory made here, so `#312` names one job of either
 *  kind. Answers its number and directory. Two claims at once each take their own (fix runs may share a queue's lanes). */
export const claimRunIn = (cfg, kind) => {
  const dir = scourStateDirOf(cfg);
  mkdirSync(dir, { recursive: true });
  for (;;) {
    const taken = readdirSync(dir).map((n) => Number(/^(?:fix|triage)-(\d+)$/.exec(n)?.[1] ?? 0));
    const n = Math.max(0, ...taken) + 1;
    try {
      mkdirSync(join(dir, `${kind}-${n}`));
      return { n, runDir: join(dir, `${kind}-${n}`) };
    } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST') throw e;
    }
  }
};
