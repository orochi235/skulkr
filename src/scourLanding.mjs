/**
 * The Scour page's landing panel (docs/scour.md "Landing"): the landing batches live fix runs are taking through their
 * merge, preflight and gate, each at the stage its run's record says, with its lanes and steps read from its
 * `scour.log`; and the fix branches waiting to land, whose runs ended without landing them (`--ready`, or a landing that
 * failed).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { currentIdFor, formerIdsIn } from './scourIds.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { liveScourOf, scourLogOf } from './delveLive.mjs';
import { branchTipIn, fixBranchesOf } from './scourFixBase.mjs';
import { runsIn } from './scourLand.mjs';
import { lanesOfRiders, trainOf } from './scourTrain.mjs';
import { LANDING_STAGES, areasOfRun, runNumbered, stageOfRun } from './fixRun.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';

const LANE = /^land: (\S+), (\d+) commits from fix runs ([\d, ]+), onto [^\s,]+(?:, for (\S+))?/;
const JOINS = /^train: (\S+) joins (\S+)'s landing/;
const ALONE = /^train: .*; landing alone$/;
/** A landing that ended red starting over on its repaired branch. */
const AGAIN = /^reland \d+: landing \S+ again$/;
const BATCH = /committed on (batch\/\S+) at /;
/** Lines naming a branch, or its id (`stroke_4-b1` for `scour233-stroke_4-b1`), that its batch or capstone left out:
 *  a merge it would not take, a branch it would not repair, a repair not started, failing its verify, or not applying. */
const OUT = [
  /^batch: (\S+)\b.* left out: /,
  /^repair (\S+) capstone(?:-\d+)?: (?:left out|not started)/,
  /^repair (\S+) capstone(?:-\d+)?(?: on \S+: .*; verify (?!passed)| failed)/,
  /^patch (\S+): the capstone repair did not apply/,
];
const PATCHED = /^patch \S+: \d+ commits on (\S+)$/;
/** The landing's newest lines it shows as what it did. */
const STEPS = 8;

/**
 * What a fix run's log (`<iso> <text>` lines) says of the landing it leads, from its run's newest start or its fall back
 * to landing alone: `line`, its newest line, and `at`, when it was written (null for none); `steps`, its newest lines
 * (`{ at, text }`); `batch`, the batch branch once its record says; `lanes`, each branch its `land:` lines merge
 * (`{ branch, run, commits }`, `run` the first fix run its line names), each lane's `out` `left out` or `repaired` once
 * a line says so. A landing that ended red and lands again merges its branches again, so `batch` and `lanes` are its
 * newest try's. Null while it rides another run's train (`train: … joins`).
 */
export const landingOfLog = (lines) => {
  const read = lines.map((l) => {
    const sp = l.indexOf(' ');
    return { at: l.slice(0, sp), text: l.slice(sp + 1) };
  });
  const alone = read.findLastIndex((l) => ALONE.test(l.text));
  const joined = read.findLastIndex((l) => JOINS.test(l.text));
  if (joined > alone) return null;
  const from = Math.max(alone, read.findLastIndex((l) => /^scour fix \d+ on /.test(l.text)));
  const after = read.slice(from + 1).filter((l) => l.at.length > 0);
  const latest = after.slice(after.findLastIndex((l) => AGAIN.test(l.text)) + 1);
  const named = (branch, token) => token === branch || branch.replace(/^\D+\d+-/, '') === token;
  const outOf = (branch) => {
    const marks = latest.flatMap((l) => {
      if (OUT.some((re) => named(branch, re.exec(l.text)?.[1]))) return ['left out'];
      const p = PATCHED.exec(l.text);
      return p && p[1] === branch ? ['repaired'] : [];
    });
    return marks.includes('left out') ? 'left out' : marks.at(-1) ?? null;
  };
  return {
    line: after.at(-1)?.text ?? null, at: after.at(-1)?.at ?? null,
    steps: after.slice(-STEPS),
    batch: latest.map((l) => BATCH.exec(l.text)?.[1]).filter(Boolean).at(-1) ?? null,
    lanes: latest.flatMap((l) => {
      const m = LANE.exec(l.text);
      return m ? [{ branch: m[1], run: Number(m[3].split(',')[0]), commits: Number(m[2]), out: outOf(m[1]), ...(m[4] ? { area: m[4] } : {}) }] : [];
    }),
  };
};

/**
 * Each landing a live fix run in `list` (`ledgerListOf`'s) leads, newest first: its `stage` and `since` from its run's
 * record, `landingOfLog`'s facts from its log, `area` and `run` (its fix run), `pid`, and each lane's `area`. A run
 * whose areas each hold a lease is one landing, under its first area's. Before its `land:` lines, its lanes are its
 * train's, its run's areas and then the riders that joined it, or a run of several areas' other areas, their commit counts null. A run riding
 * another's train leads none.
 */
export const landingsIn = (cfg, list, runs = fixRunsIn(cfg)) => {
  const train = trainOf(cfg);
  const former = formerIdsIn(cfg, cfg.root);
  const byBranch = new Map();
  // A lane names its area; a line from before lanes did is read by its run, which names one area.
  const byRun = new Map(list.filter((l) => l.running?.run != null).map((l) => [l.running.run, l.area]));
  const riding = (l) => train && train.pid !== l.running.pid && train.riders.some((r) => r.pid === l.running.pid);
  const leads = new Map();
  for (const l of list.filter((x) => x.running?.does === 'fix' && x.running.run != null && !riding(x))) {
    const run = runNumbered(runs, l.running.run);
    if (!run || !LANDING_STAGES.includes(run.stage)) continue;
    const first = areasOfRun(run)[0]?.area;
    if (!leads.has(run.n) || l.area === first) leads.set(run.n, { l, run });
  }
  const found = [...leads.values()].map(({ l, run }) => {
    const path = scourLogOf(cfg, l.id);
    const led = train?.pid === l.running.pid
      ? [train.leader, ...areasOfRun(run).filter((a) => a.area !== train.leader.area).map((a) => ({ area: a.area, branch: train.leader.branch })), ...lanesOfRiders(train.riders)]
      : [];
    const log = (existsSync(path) ? landingOfLog(readFileSync(path, 'utf8').split('\n').filter(Boolean)) : null)
      ?? { line: null, at: null, steps: [], batch: null, lanes: [] };
    const since = run.landingSince ?? l.running.since;
    const landing = { ...log, stage: run.stage, since, line: log.line ?? '' };
    for (const r of led) byBranch.set(r.branch, r.area);
    const lanes = landing.lanes.length ? landing.lanes
      : led.length ? led.map((r) => ({ branch: r.branch, commits: null, area: r.area }))
        : areasOfRun(run).filter((a) => a.area !== l.area).map((a) => ({ branch: run.branch, run: run.n, commits: null, area: a.area }));
    const repairs = repairsIn(join(run.dir, 'jobs'), landing, former);
    return { ...landing, repairs, area: l.area, run: run.n, pid: l.running.pid, lanes: lanes.map((x) => ({ ...x, area: x.area ?? byRun.get(x.run) ?? byBranch.get(x.branch) ?? areaOfBranch(x.branch, former) })) };
  });
  return found.sort((a, b) => (b.since ?? '').localeCompare(a.since ?? ''));
};

/** Sets each landing of `landings` (`landingsIn`'s) as `landing` and `landingRepairs` on the `running` of every area in
 *  `list` its fix run holds, found by run in `runs`: a guided group's areas share one landing, so each wears its stage. */
export const markLandings = (list, landings, runs) => {
  for (const g of landings) {
    for (const l of list) if (l.running?.run != null && runNumbered(runs, l.running.run)?.n === g.run) Object.assign(l.running, { landing: g.stage, landingRepairs: g.repairs });
  }
};

const REPAIR_LOG = { conflict: /^repair-conflict-.*\.log$/, capstone: /^repair-capstone(-\d+)?\.log$/, reland: /^repair-reland-\d+\.log$/ };

/**
 * The repairs a landing waits on, read from its fix run's `jobs` directory, newest first: `{ kind, area, phase, now }`,
 * `kind` `conflict` while it combines (a branch that conflicted with the batch), or while it repairs `capstone` (a
 * branch a red gate's failures were laid at) or `reland` (the branch of a landing that ended red, `scourReland.mjs`);
 * `phase` `repairing` or, once its log says so, `verifying`; `now` its log's newest `skulkr:` line (`on the fleet as …`),
 * or null. A conflict repair counts from the landing's start until the landing's newest line reports it done. While it
 * repairs, the newest reland repair counts where it is the newest repair, else the capstone repairs since it. `area` is
 * the id the job's area has now, under `former` (`formerIdsIn`'s).
 */
export const repairsIn = (jobsDir, landing, former = {}) => {
  const kinds = landing.stage === 'combining' ? ['conflict'] : landing.stage === 'repairing' ? ['capstone', 'reland'] : [];
  if (!kinds.length || !existsSync(jobsDir)) return [];
  const since = Date.parse(landing.since);
  const logs = readdirSync(jobsDir).flatMap((id) => {
    const dir = join(jobsDir, id);
    if (!statSync(dir).isDirectory()) return [];
    return readdirSync(dir).flatMap((f) => kinds.filter((k) => REPAIR_LOG[k].test(f)).map((kind) => ({ kind, id, path: join(dir, f), at: statSync(join(dir, f)).mtimeMs })));
  }).filter((l) => l.at >= since).sort((a, b) => b.at - a.at);
  const reland = logs.find((l) => l.kind === 'reland');
  const live = kinds[0] === 'conflict' ? logs.filter((l) => !(/conflict repair/.test(landing.line) && landing.line.includes(l.id))).slice(0, 1)
    : logs[0]?.kind === 'reland' ? [logs[0]] : logs.filter((l) => l.kind === 'capstone' && (!reland || l.at > reland.at));
  return live.map((l) => {
    const said = readFileSync(l.path, 'utf8').split('\n').filter((x) => x.startsWith('skulkr: '));
    return {
      kind: l.kind, area: currentIdFor(former, l.id.replace(/(-b\d+|~reland-\d+)$/, '')),
      phase: said.some((x) => x === "skulkr: verifying the fixer's commits") ? 'verifying' : 'repairing',
      now: said.at(-1)?.slice('skulkr: '.length) ?? null,
    };
  });
};

/** The areas other than `self` whose live fix run's record says it is combining its batch, before it takes the merge
 *  lock. */
export const combiningIn = (cfg, self) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => id !== self).filter((id) => {
    const live = liveScourOf(cfg, id, 0);
    return live?.does === 'fix' && live.run != null && stageOfRun(cfg, live.run) === 'combining';
  });
};

/** The area a scour fix branch (`scour<N>-<area>-b<k>`) is for, by the id it has now under `former` (`formerIdsIn`'s):
 *  a branch made before a rename names the area's old id. */
export const areaOfBranch = (branch, former = {}) => {
  const area = /^scour\d+-(.+)-b\d+$/.exec(branch)?.[1];
  return area === undefined ? null : currentIdFor(former, area);
};

/**
 * Each area's newest verified fix branch that `main` does not hold, while no fix run on the area is live in `list` and
 * no live landing (`landings`, from `landingsIn`) carries it:
 * `{ area, branch, run, commits, fixed, ready, at }`, `ready` when its run was told `--ready` (else its landing failed
 * or was stopped), `fixed` the defects its carried runs' batches say they fixed, `at` when that run finished. Oldest
 * first, the order they would land in.
 */
export const waitingBranchesIn = (cfg, root, list, runs, landings = []) => {
  const git = gitIn(root);
  const main = cfg.git.main;
  let unmerged;
  try {
    unmerged = new Set(git('for-each-ref', `--no-merged=${main}`, '--format=%(refname:short)', 'refs/heads/').split('\n').filter(Boolean));
  } catch { return []; }
  const live = new Set(list.filter((l) => l.running?.does === 'fix').map((l) => l.area));
  const landing = new Set(landings.flatMap((l) => l.lanes.map((x) => x.branch)));
  const areas = [...new Set(runs.flatMap(areasOfRun).map((a) => a.area).filter((a) => !live.has(a)))];
  return areas.flatMap((area) => {
    const newest = fixBranchesOf(area, runs, branchTipIn(git)).find((b) => b.ok);
    if (!newest || !unmerged.has(newest.branch) || landing.has(newest.branch)) return [];
    const base = git('merge-base', newest.branch, main);
    const carried = new Set(runsIn(git, runs, area, newest.branch, base));
    const record = runs.find((r) => r.n === newest.run)?.record;
    const fixed = runs.filter((r) => carried.has(r.n)).flatMap(areasOfRun).filter((a) => a.area === area).flatMap((a) => a.batches)
      .filter((b) => b.branch).reduce((k, b) => k + (b.verdicts ?? []).filter((v) => v.verdict === 'fixed').length, 0);
    return [{
      area, branch: newest.branch, run: newest.run, commits: Number(git('rev-list', '--count', `${base}..${newest.branch}`)), fixed,
      ready: record?.ready === newest.branch, at: record?.finished ?? record?.started ?? null,
    }];
  }).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
};
