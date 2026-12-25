/**
 * `skulkr scour drive ls` (docs/scour.md "Guided fix runs"): every guided run `main` does not hold yet, with what it is
 * doing and who holds it, so a session picking up after a handoff finds the runs it inherited; and the area locks whose
 * holder has died.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { clearDeadLease, heldAlive, leaseAt } from './lease.mjs';
import { gitIn } from './batch.mjs';
import { holds, landed } from './scourCycles.mjs';
import { areasOfRun } from './fixRun.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { GUIDED } from './scourGuideLog.mjs';
import { jobDirOf, lockOf } from './scourGuideRun.mjs';
import { readJson } from './json.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { createStatesLookup, heldDefectsOf, heldTallyOf, tallyText } from './fixRunTally.mjs';
import { createServedLookup } from './saturationList.mjs';

/** Whether `landing` (a run record's) left out the branch whose id (`<area>-b<k>`) is `branchId`: a batch can land
 *  `main` and leave the run's own branch behind, its capstone repair failing. */
export const leftOutOf = (landing, branchId) => typeof landing === 'string'
  && [...landing.matchAll(/left out ([^;]*)/g)].some((m) => m[1].split(/,\s*|\s+and\s+|\s+/).includes(branchId));

/** Whether guided run `record` (with its `guide`, `GUIDED`'s) landed: its landing landed `main` and took its branch. */
export const guidedLandedOf = (record, guide) => landed(record.landing)
  && !(guide && leftOutOf(record.landing, guide.group ? guide.branch.replace(/^scour\d+-/, '') : `${guide.area}-b${guide.n}`));

/** A lease's holder as a row shows it: its Claude Code or Codex session when it names one, else its pid. */
const holderOf = (lease) => (lease ? { pid: lease.pid ?? null, session: lease.session ?? null, configDir: lease.configDir ?? null, since: lease.at ?? null } : null);

/**
 * The guided runs in `runs` (`fixRunsIn`'s) not dropped and not landed, oldest first, one row per run: `{ run, area,
 * branch, state, holder, alive, landing, since, defects, tally, result }`, read by its first area, `tally` over its
 * defects in every area (`heldTallyOf`'s, each area's states read through `statesOf`, `createStatesLookup`'s) and
 * `result` its text (`tallyText`). `state` is `landing` while a live `--land` holds the area, `fixing` while a live
 * session does, `not landed` once a landing ended without landing it (`landing` says how), `left out` once one landed
 * `main` without its branch, and `orphaned` when nothing live holds an unfinished run; `alive` whether `holder` (the
 * area's lock, null when there is none) still runs. A guided group's run also has `with`, its other areas.
 * `inMain(branch, base)` answers whether `main` holds a branch that has moved past `base`: a row whose branch it holds
 * reads `landed, unrecorded`.
 */
export const guidedRunsIn = (cfg, runs, inMain, statesOf) => openGuidedRunsIn(runs)
  .map(({ run: r, guide }) => {
    const [first, ...others] = areasOfRun(r);
    const { area } = first;
    const lease = leaseAt(lockOf(cfg, area));
    const own = lease && lease.jobs === `fix-${first.run}` ? lease : null;
    const alive = heldAlive(own);
    const branch = guide?.branch ?? null;
    const state = branch && inMain(branch, guide.base) ? 'landed, unrecorded'
      : alive ? (own.landing ? 'landing' : 'fixing')
        : r.record.finished ? (landed(r.record.landing) ? 'left out' : 'not landed') : 'orphaned';
    const held = heldDefectsOf(r);
    const tally = heldTallyOf(r, held, statesOf);
    return { run: r.n, area, branch, state, holder: holderOf(own), alive, landing: r.record.landing ?? null, since: r.record.started ?? r.started, defects: held.reduce((n, h) => n + h.ids.length, 0), tally, result: tallyText(tally), ...(others.length ? { with: others.map((a) => a.area) } : {}) };
  });

/** The guided runs in `runs` (`fixRunsIn`'s) not dropped and not landed, oldest first: `{ run, guide }`, `guide` its
 *  first area's `GUIDED` record. What `scour drive ls` lists, and what a hybrid drive leaves out. */
export const openGuidedRunsIn = (runs) => runs
  .filter((r) => r.record?.guided && !r.record.dropped && areasOfRun(r).length)
  .flatMap((r) => {
    const [first] = areasOfRun(r);
    const guide = readJson(join(jobDirOf(first, first.area, r.record.guide?.n ?? 1), GUIDED));
    return guidedLandedOf(r.record, guide) ? [] : [{ run: r, guide }];
  });

/** Whether `lease` is a guided run's whose run has landed. A session holds its run's areas for as long as it lives, and
 *  a landing by hand is made in another, so the lock outlasts the run. A lease `--land` holds is that landing's own. */
const outlivesRun = (dir, lease) => {
  if (!lease?.guided || lease.landing || !lease.jobs) return false;
  const run = join(dir, lease.jobs);
  const record = readJson(join(run, 'record.json'));
  if (!record) return false;
  const [first] = areasOfRun({ record, dir: run });
  const guide = first && readJson(join(jobDirOf(first, first.area, record.guide?.n ?? 1), GUIDED));
  return guidedLandedOf(record, guide);
};

/** Removes each area lock under the scour state whose holder is dead, or whose guided run has landed (`outlivesRun`),
 *  so none waits for the next command on its area (Mike, 2026-12-06: "get rid of the fucking stale locks"). `scour ls`,
 *  `scour drive ls`, and `scour land --hand` run it. Answers how many it removed. */
export const clearStaleLocks = (cfg) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((area) => {
    const lock = join(dir, area, 'lock');
    if (!existsSync(lock)) return false;
    if (clearDeadLease(lock)) return true;
    if (!outlivesRun(dir, leaseAt(lock))) return false;
    rmSync(lock, { force: true });
    return true;
  }).length;
};

/** Each area lock under the scour state whose holder is dead: `{ area, does, run, holder }`, a fix run's `run` its
 *  number; none once `clearStaleLocks` has run, but one whose holder died since. */
export const staleLocksIn = (cfg) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((area) => {
    const lease = existsSync(join(dir, area, 'lock')) ? leaseAt(join(dir, area, 'lock')) : null;
    if (!lease || heldAlive(lease)) return [];
    return [{ area, does: lease.does ?? null, run: Number(/^fix-(\d+)$/.exec(lease.jobs ?? '')?.[1]) || null, holder: holderOf(lease) }];
  });
};

/** `guide ls`'s rows: `{ runs, stale }`, `guidedRunsIn`'s with `main` read in `root`, and `staleLocksIn`'s. Each area's
 *  defect states are `list`'s (`ledgerListOf`'s, with `rulings`, `rulingsUnder`'s), else read for the areas listed.
 *  @param {readonly any[] | null} [list] */
export const guidedListIn = (cfg, root, runs = fixRunsIn(cfg), list = null, rulings = []) => {
  const git = gitIn(root);
  const inMain = (branch, base) => {
    try {
      const tip = git('rev-parse', '--verify', '-q', branch);
      return !base?.startsWith(tip) && !tip.startsWith(base ?? '-') && holds(git, cfg.git.main, tip);
    } catch { return false; }
  };
  const served = list ? null : createServedLookup(cfg, root, runs);
  const states = createStatesLookup(cfg, (area) => (list ? list.filter((l) => l.area === area) : [served(area)].filter(Boolean)), runs, list ? rulings : rulingsUnder(cfg, root));
  return { runs: guidedRunsIn(cfg, runs, inMain, states), stale: staleLocksIn(cfg) };
};

const ageOf = (iso, now) => {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  return min < 60 ? `${min}m` : min < 48 * 60 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
};

const whoOf = (h) => (!h ? '-' : h.session ? `session ${h.session.slice(0, 8)}` : `pid ${h.pid}`);

/** `guide ls`'s lines: one per open guided run, then one per stale lock. */
export const guideListLines = ({ runs, stale }, now = Date.now()) => {
  if (!runs.length && !stale.length) return ['no guided runs open, and no stale locks'];
  const width = Math.max(4, ...runs.map((r) => r.area.length));
  const tallyWidth = Math.max(0, ...runs.map((r) => r.result?.length ?? 0));
  const lines = runs.map((r) => [
    String(r.run).padStart(4), r.area.padEnd(width), r.state.padEnd(18), ageOf(r.since, now).padStart(4),
    ...(tallyWidth ? [(r.result ?? '').padEnd(tallyWidth)] : []),
    `${whoOf(r.holder)}${r.holder && !r.alive ? ' (dead)' : ''}`,
    ...(r.with ? [`with ${r.with.join(', ')}`] : []),
    (r.state === 'not landed' || r.state === 'left out') && r.landing ? `: ${r.landing}` : '',
  ].join('  ').trimEnd());
  if (stale.length) {
    lines.push('', 'stale locks (holder dead; the next command on the area clears it):');
    for (const s of stale) lines.push(`  ${s.area}: ${s.does ?? 'scour'}${s.run ? ` fix-${s.run}` : ''}, ${whoOf(s.holder)}, since ${s.holder?.since ?? '?'}`);
  }
  return lines;
};
