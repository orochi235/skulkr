/**
 * The Scour page's landing panel (docs/scour.md "Landing"): the landing batches live fix runs are taking through their
 * merge, preflight and gate, read from their `scour.log`, and the fix branches waiting to land, whose runs ended without
 * landing them (`--ready`, or a landing that failed).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { currentIdFor, formerIdsIn } from './scourIds.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { liveScourOf, scourLogOf } from './delveLive.mjs';
import { branchTipIn, fixBranchesOf } from './scourFixBase.mjs';
import { runsIn } from './scourLand.mjs';
import { trainOf } from './scourTrain.mjs';
import { areasOfRun } from './fixRun.mjs';

const LANE = /^land: (\S+), (\d+) commits from fix runs ([\d, ]+), onto /;
const JOINS = /^train: (\S+) joins (\S+)'s landing/;
const ALONE = /^train: .*; landing alone$/;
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

/** The stage running after each landing line, the first that matches: a step's line is written when it ends, so a
 *  `record:` line means the preflight is running, a `preflight:` line the gate, and a gate that passed (or lands over
 *  failures `main` has too) the merge into `main`, which may wait for its checkout. */
const STAGES = /** @type {const} */ ([
  // A guided run's commits are checked before its landing boards (`scourGuideVerify.mjs`).
  ['verifying', /^verify \S+: checking the guided commits/],
  ['boarding', /^train: waiting /],
  ['waiting', /^batch: waiting for the merge lock/],
  ['merging', /^land: waiting: /],
  // After a passed gate: `main` merged in without gating again (`gateRun.mjs`), then the fast-forward itself.
  ['merging', /^batch: .*, not testing again$/],
  ['merging', /^land: \S+ (?:fast-forwarded to|merged the batch at) /],
  ['combining', LANE],
  ['combining', /^batch: /],
  ['preflight', /^record: /],
  ['gate', /^preflight: /],
  ['merging', /^gate: \S+ passed$/],
  ['merging', /^gate: .*; landing over them$/],
  ['gate', /^gate: /],
  ['repairing', /^capstone/],
]);

const stageOf = (text) => STAGES.find(([, re]) => re.test(text))?.[0] ?? null;

/**
 * The landing a fix run's log (`<iso> <text>` lines) shows it leading: `stage` and `line`, its newest landing line and
 * that line's stage; `since`, when its first landing line was written; `batch`, the batch branch once its record says;
 * `lanes`, each branch its `land:` lines merge (`{ branch, run, commits }`, `run` the first fix run its line names). Null while it has not reached its landing, or
 * when it rides another run's (`train: … joins`) and has not fallen back to landing alone. `at` is when it last wrote
 * any line, `steps` its newest lines (`{ at, text }`), and each lane's `out` is `left out` or `repaired` once a line
 * says so.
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
  const tail = read.slice(from + 1).filter((l) => stageOf(l.text));
  if (!tail.length) return null;
  const last = tail.at(-1);
  const after = read.slice(from + 1).filter((l) => l.at.length > 0);
  const named = (branch, token) => token === branch || branch.replace(/^\D+\d+-/, '') === token;
  const outOf = (branch) => {
    const marks = after.flatMap((l) => {
      if (OUT.some((re) => named(branch, re.exec(l.text)?.[1]))) return ['left out'];
      const p = PATCHED.exec(l.text);
      return p && p[1] === branch ? ['repaired'] : [];
    });
    return marks.includes('left out') ? 'left out' : marks.at(-1) ?? null;
  };
  return {
    stage: stageOf(last.text), line: last.text, since: tail[0].at, at: after.at(-1).at,
    steps: after.slice(-STEPS),
    batch: tail.map((l) => BATCH.exec(l.text)?.[1]).filter(Boolean).at(-1) ?? null,
    lanes: tail.flatMap((l) => {
      const m = LANE.exec(l.text);
      return m ? [{ branch: m[1], run: Number(m[3].split(',')[0]), commits: Number(m[2]), out: outOf(m[1]) }] : [];
    }),
  };
};

/**
 * Each landing a live fix run in `list` (`ledgerListOf`'s) leads, newest first: `landingOfLog`'s, with `area` and `run`
 * (its fix run) and `pid`, and each lane's `area`. Before its `land:` lines, its lanes are its own branch and the
 * riders that joined its train, their commit counts null. A run leading the open train whose log shows no landing yet
 * (one started before leaders logged their wait for the merge lock) is `waiting` since the train opened.
 */
export const landingsIn = (cfg, list) => {
  const train = trainOf(cfg);
  const former = formerIdsIn(cfg, cfg.root);
  const byBranch = new Map();
  // A lane's run names its area; a guided group's run lands one lane per area, each taking the next of the run's areas.
  const byRun = new Map();
  for (const l of list) if (l.running?.run != null) byRun.set(l.running.run, [...(byRun.get(l.running.run) ?? []), l.area]);
  const found = list.filter((l) => l.running?.does === 'fix').flatMap((l) => {
    const path = scourLogOf(cfg, l.id);
    const led = train?.pid === l.running.pid ? [train.leader, ...train.riders] : [];
    const landing = (existsSync(path) ? landingOfLog(readFileSync(path, 'utf8').split('\n').filter(Boolean)) : null)
      ?? (led.length && train.open ? { stage: 'boarding', line: 'train: waiting for the merge lock', since: train.at, batch: null, lanes: [] } : null);
    if (!landing) return [];
    for (const r of led) byBranch.set(r.branch, r.area);
    const lanes = landing.lanes.length ? landing.lanes
      : led.length ? led.map((r) => ({ branch: r.branch, commits: null })) : [];
    const run = l.running.run ?? null;
    const repairs = run === null ? [] : repairsIn(join(scourStateDirOf(cfg), `fix-${run}`, 'jobs'), landing, former);
    return [{ ...landing, repairs, area: l.area, run, pid: l.running.pid, lanes: lanes.map((x, k) => ({ ...x, area: byRun.get(x.run)?.[lanes.slice(0, k).filter((y) => y.run === x.run).length] ?? byBranch.get(x.branch) ?? areaOfBranch(x.branch, former) })) }];
  });
  return oneLandingPerProcess(found).sort((a, b) => b.since.localeCompare(a.since));
};

/** `landings` with a guided group's, which every member's run reports under the one process landing them all, folded
 *  into its lowest run's: each other member a lane of it, unless one already names its area. */
export const oneLandingPerProcess = (landings) => {
  const byPid = new Map();
  for (const g of landings) byPid.set(g.pid, [...(byPid.get(g.pid) ?? []), g]);
  return [...byPid.values()].map((group) => {
    if (group.length === 1) return group[0];
    const [lead, ...rest] = [...group].sort((a, b) => (a.run ?? Infinity) - (b.run ?? Infinity));
    const named = new Set(lead.lanes.map((x) => x.area));
    const branch = lead.lanes[0]?.branch;
    const members = rest.filter((m) => !named.has(m.area))
      .map((m) => ({ branch: m.lanes[0]?.branch ?? branch, run: m.run ?? undefined, commits: null, area: m.area }));
    return { ...lead, lanes: [...lead.lanes, ...members] };
  });
};

const REPAIR_LOG = { conflict: /^repair-conflict-.*\.log$/, capstone: /^repair-capstone(-\d+)?\.log$/ };
const REPAIRING = /^capstone: \d+ failures/;

/**
 * The repairs a landing waits on, read from its fix run's `jobs` directory, newest first: `{ kind, area, phase, now }`,
 * `kind` `conflict` while it combines (a branch that conflicted with the batch) or `capstone` while it repairs (a branch
 * a red gate's failures were laid at); `phase` `repairing` or, once its log says so, `verifying`; `now` its log's newest
 * `skulkr:` line (`on the fleet as …`), or null. A conflict repair counts from the landing's first line until the
 * landing's newest line reports it done; capstone repairs from the gate's failures until the batch is rebuilt. `area` is
 * the id the job's area has now, under `former` (`formerIdsIn`'s).
 */
export const repairsIn = (jobsDir, landing, former = {}) => {
  const kind = landing.stage === 'combining' ? 'conflict' : landing.stage === 'repairing' && REPAIRING.test(landing.line) ? 'capstone' : null;
  if (!kind || !existsSync(jobsDir)) return [];
  const since = Date.parse(landing.since);
  const logs = readdirSync(jobsDir).flatMap((id) => {
    const dir = join(jobsDir, id);
    if (!statSync(dir).isDirectory()) return [];
    return readdirSync(dir).filter((f) => REPAIR_LOG[kind].test(f)).map((f) => ({ id, path: join(dir, f), at: statSync(join(dir, f)).mtimeMs }));
  }).filter((l) => l.at >= since).sort((a, b) => b.at - a.at);
  const live = kind === 'conflict' ? logs.filter((l) => !(/conflict repair/.test(landing.line) && landing.line.includes(l.id))).slice(0, 1) : logs;
  return live.map((l) => {
    const said = readFileSync(l.path, 'utf8').split('\n').filter((x) => x.startsWith('skulkr: '));
    return {
      kind, area: currentIdFor(former, l.id.replace(/-b\d+$/, '')),
      phase: said.some((x) => x === "skulkr: verifying the fixer's commits") ? 'verifying' : 'repairing',
      now: said.at(-1)?.slice('skulkr: '.length) ?? null,
    };
  });
};

/** The areas other than `self` whose live fix run leads a landing that is combining its batch, before it takes the
 *  merge lock. */
export const combiningIn = (cfg, self) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => id !== self).filter((id) => {
    if (liveScourOf(cfg, id, 0)?.does !== 'fix') return false;
    const path = scourLogOf(cfg, id);
    return existsSync(path) && landingOfLog(readFileSync(path, 'utf8').split('\n').filter(Boolean))?.stage === 'combining';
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
