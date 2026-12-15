/**
 * Landing a scour fix run (docs/scour.md "Landing"): the area's newest fix branch, which holds all of its unlanded
 * fixes, goes through the rounds' batch, gate, capstone repair and fast-forward of `main` (`land.mjs:batchAndTest`),
 * under scour's own names (`scour<N>-<area>-b<k>`, `batch/<date>-scour<N>`). It commits its own record, every fix run
 * whose batches it carries, and rewrites the defect registry; it neither retries rounds' left-out branches nor leaves
 * its own for them, since a branch that does not land stays the area's newest and the next fix run stacks on it.
 */
import { appendFileSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { capstoneRepairer } from './capstone.mjs';
import { namesFor } from './config.mjs';
import { conflictRepairer } from './conflict.mjs';
import { batchAndTest } from './land.mjs';
import { checksFor, firstGateUnchecked } from './preflight.mjs';
import { writeRegistry } from './registry.mjs';
import { gateBaseline } from './repair.mjs';
import { fixBranchesOf } from './scourFixBase.mjs';
import { fixRecordDirOf, formerLandedDirOf, landedDirOf, scourStateDirOf } from './scourPaths.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { areasOfRun } from './fixRun.mjs';
import { awaitResult, dropTrain, gatherRiders, joinTrain, lanesOfRiders, openTrain, postResults, trainOf } from './scourTrain.mjs';
import { combiningIn } from './scourLanding.mjs';
import { fleetDir, handFleetToGate, waitForFleet } from './fleet.mjs';
import { ledgerOf } from './ledger.mjs';
import { writeLanded } from './saturateLand.mjs';
import { verifyOf } from './verify.mjs';
import { writeJson } from './json.mjs';
import { createEjector } from './scourEject.mjs';
import { revertedShasIn, withRevertedShasRead } from './scourReverts.mjs';
import { holds, landed } from './scourCycles.mjs';

/** `cfg` with scour's names in place of the rounds': its branches, batches, trees and jobs all read `scour`. */
export const scourCfgOf = (cfg) => {
  const naming = { ...cfg.naming, prefix: 'scour', batch: undefined };
  return { ...cfg, naming, names: namesFor(cfg.name, naming) };
};

/** The fix runs among `runs` with a batch branch in `branch`'s stack above `commit`, by number. */
export const runsIn = (git, runs, area, branch, commit) => {
  const held = new Set(git('rev-list', `${commit}..${branch}`).split('\n').filter(Boolean));
  return [...new Set(fixBranchesOf(area, runs).filter((b) => {
    try {
      return held.has(git('rev-parse', `${b.branch}^{commit}`));
    } catch {
      return false;
    }
  }).map((b) => b.run))].sort((a, b) => a - b);
};

/**
 * Commits on the batch at `tree` the records of `runs` (`fixRunsIn`'s), one per run (an old group's member each its
 * own), the ledgers of `areas` as `scour land` would, and the registry. The ledgers go too because the registry closes
 * only defects they hold: one never landed by hand would otherwise read as not landed after its fixes are on `main`.
 * Answers `{ tip, path }`.
 */
export const commitFixRecord = (cfg, tree, { runs, areas }) => {
  const git = gitIn(tree);
  const reverted = revertedShasIn(git('log', '--format=%B', `${cfg.git.main}..HEAD`));
  const records = new Map(runs.flatMap((r) => [[r.n, r.dir], ...areasOfRun(r).map((a) => [a.run, a.dir])]));
  const paths = [...records].filter(([, dir]) => existsSync(join(dir, 'record.json'))).map(([n, dir]) => {
    const to = fixRecordDirOf(cfg, n);
    mkdirSync(join(tree, to), { recursive: true });
    const from = join(dir, 'record.json');
    const record = JSON.parse(readFileSync(from, 'utf8'));
    const read = withRevertedShasRead(record, reverted);
    // The run's own copy too, which the fix queue reads, so a reverted defect is open again there.
    if (read !== record) writeJson(from, read, 1);
    // Its stage is the live landing's, which the committed copy would only ever show mid-landing.
    const { stage: _s, landingSince: _l, ...committed } = read;
    writeJson(join(tree, to, 'record.json'), committed, 1);
    return to;
  });
  for (const area of areas) {
    const ledger = ledgerOf(cfg, area);
    if (!ledger?.occasions.length) continue;
    const dir = landedDirOf(cfg, ledger);
    writeLanded(cfg, tree, area, ledger, join(tree, dir));
    const former = formerLandedDirOf(cfg, ledger);
    rmSync(join(tree, former), { recursive: true, force: true });
    paths.push(dir);
    if (git('ls-files', '--', former)) paths.push(former);
  }
  paths.push(writeRegistry(cfg, git, tree));
  git('add', '-A', '--', ...paths);
  const trailer = cfg.record.trailer ? `\n\n${cfg.record.trailer}` : '';
  git('commit', '-q', '-m', `record scour fix ${runs.map((r) => r.n).join(', ')} on ${areas.join(', ')}${trailer}`);
  return { tip: git('rev-parse', 'HEAD'), path: paths.map((p) => `${p}/`).join(', ') };
};

/**
 * Whether `main` at `mainTip` holds rider `r` (`{ branch, tip }`): its branch as the batch merged it, which a capstone
 * repair may have rebuilt past `tip`, or `tip` itself. Checking `tip` alone read a repaired rider as not landed, and it
 * landed again alone (run 436).
 */
export const riderLandedIn = (git, r, mainTip) => [r.branch, r.tip].some((ref) => {
  try { git('merge-base', '--is-ancestor', git('rev-parse', '--verify', '-q', `${ref}^{commit}`), mainTip); return true; } catch { return false; }
});

/**
 * Lands `branch`, area `area`'s newest fix branch, from fix run `ctx` (its jobs, its frozen tree, its run directory as
 * `nightDir`). `runs` are the fix runs on record (`fixRunsIn`). Rides an open landing train when there is one
 * (`scourTrain.mjs`), else leads one, landing every rider's branch in the same batch; `train: false` lands alone.
 * `waitMs` is how long a leader waits for runs about to land (a spot fix's 0), and only for those `runner`'s job
 * listing says are due within it (`etasOf`); it waits for the merge lock regardless.
 * `onGate` hears each gate this process runs (`batchAndTest`'s), and `ctx.setStage`, where given, each stage the landing
 * reaches. Answers the landing's report, as a round's batch step words it.
 */
export const landFixBranch = async ({ ctx, cfg, root, area, branch, runs, say, train = true, waitMs = (cfg.saturate.landWait ?? 0) * 1000, pollMs, runner = null, lanes: extra = [], onGate = undefined }) => {
  const git = gitIn(root);
  const tip = git('rev-parse', `${branch}^{commit}`);
  // `extra`, a guided group's other areas on the same branch, land in the same batch as `area`, whether it leads or rides.
  const own = [{ area, branch }, ...extra.map((l) => ({ area: l.area, branch: l.branch }))];
  if (!train || cfg.saturate.trains === false) return landBranches({ ctx, cfg, root, onGate, lanes: own, runs, say });
  const leader = trainOf(cfg);
  if (leader && await joinTrain(cfg, { area, branch, tip, ...(extra.length ? { lanes: own.slice(1) } : {}) })) {
    ctx.setStage?.('boarding');
    say(`train: ${branch} joins ${leader.leader.area}'s landing (pid ${leader.pid})`);
    const result = await awaitResult(cfg, area, leader, { pollMs });
    if (result?.landed) return `landed with ${leader.leader.area}: ${result.report}`;
    // The leader's batch left this branch out, went red, or died: land alone, from the branch as it was.
    say(`train: ${result ? `not landed with ${leader.leader.area} (${result.report})` : `${leader.leader.area}'s landing ended with no result`}; landing alone`);
    restoreBranch(git, branch, tip, cfg.git.main);
    return landBranches({ ctx, cfg, root, onGate, lanes: own, runs: fixRunsIn(cfg), say });
  }
  if (!await openTrain(cfg, { area, branch })) return landBranches({ ctx, cfg, root, onGate, lanes: own, runs, say });
  ctx.setStage?.('boarding');
  let freeFleet = () => {};
  try {
    const waited = { soon: 0, lock: 0, combining: 0, fleet: 0 };
    const boarded = Date.now();
    const skip = extra.map((l) => l.area);
    const round = scourCfgOf(cfg).names.branchOf(branch)?.round;
    // Boarding for the fleet (docs/scour.md "Landing train"): the gate is taken before the train closes.
    const fleet = cfg.saturate.boardForFleet === false ? null : async () => {
      const release = await waitForFleet(fleetDir(cfg.name), { tenant: cfg.name, round }, {
        pollMs,
        onWait: ({ holder, ahead }) => {
          const behind = holder ? `${holder.tenant} round ${holder.round}` : ahead[0] ? `${ahead[0].tenant} round ${ahead[0].round}` : 'another gate';
          say(`train: boarding while waiting for the fleet, behind ${behind}`);
        },
      });
      freeFleet = handFleetToGate(release);
    };
    const riders = await gatherRiders(cfg, area, { waitMs, pollMs, say, waited, skip, fleet, jobs: () => runner?.jobs?.(new Date(Date.now() - 86_400_000).toISOString()) ?? [], combining: () => (cfg.saturate.boardWhileCombining === false ? [] : combiningIn(cfg, area).filter((id) => !skip.includes(id))) });
    const landStart = Date.now();
    const riding = lanesOfRiders(riders);
    if (riding.length) say(`train: landing ${riding.map((l) => l.area).join(', ')} in the same batch`);
    const report = await landBranches({ ctx, cfg, root, onGate, lanes: [...own, ...riding], runs: riders.length ? fixRunsIn(cfg) : runs, say });
    const mainTip = git('rev-parse', cfg.git.main);
    await postResults(cfg, Object.fromEntries(riders.map((r) => [r.area, { landed: riderLandedIn(git, r, mainTip), report }])));
    noteLanding(cfg, {
      at: new Date().toISOString(), area, riders: riding.map((l) => l.area), boardMin: (landStart - boarded) / 60_000,
      waitedMin: Object.fromEntries(Object.entries(waited).map(([k, ms]) => [k, ms / 60_000])), landMin: (Date.now() - landStart) / 60_000,
      landPreflight: cfg.saturate.landPreflight !== false, boardWhileCombining: cfg.saturate.boardWhileCombining !== false,
      landed: landed(tip), report,
    });
    return report;
  } finally {
    freeFleet();
    dropTrain(cfg);
  }
};

/** Appends a train leader's landing to `<state>/scour/landings.jsonl`, what `scripts/landingWatch.mjs` reads to judge
 *  `saturate.landPreflight` and `boardWhileCombining`; past 1 MB it keeps its newer half. */
const noteLanding = (cfg, entry) => {
  const file = join(scourStateDirOf(cfg), 'landings.jsonl');
  try {
    if (existsSync(file) && statSync(file).size > 1_000_000) {
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      writeFileSync(file, `${lines.slice(Math.floor(lines.length / 2)).join('\n')}\n`);
    }
    appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch { /* a note, never a reason to fail a landing */ }
};

/**
 * Whether a landing's first gate takes the preflight: `saturate.landPreflight`, unless a lane carries a guided fix run
 * whose commits no verify passed, so the preflight's checks are their first and the gate is spared them (2026-12-02).
 * A guided run's `--land` verifies first (`scourGuideVerify.mjs`) and refuses any verify that did not pass, so only
 * one landed with no verify configured takes it (2026-12-06).
 */
export const landPreflightFor = (cfg, lanes, runs) =>
  lanes.some((l) => runs.some((r) => l.carried.includes(r.n) && r.record?.guided
    && areasOfRun(r).some((a) => a.batches.some((b) => b.guided && b.branch && b.verify?.ok !== true)))) || cfg.saturate.landPreflight;

/** Commits the records of the lanes the batch merged, once per branch (a guided group's areas share one); a lane left
 *  out records nothing, so its defects stay open. */
export const recordMerged = (cfg, tree, lanes, runs) => {
  if (!lanes.length) return { tip: gitIn(tree)('rev-parse', 'HEAD'), path: 'no record, every branch left out' };
  const byBranch = [...new Set(lanes.map((l) => l.branch))].map((branch) => lanes.filter((l) => l.branch === branch));
  return byBranch.map((same) => commitFixRecord(cfg, tree, { runs: runs.filter((x) => same.some((l) => l.carried.includes(x.n))), areas: same.map((l) => l.area) }))
    .reduce((a, b) => ({ tip: b.tip, path: a.path ? `${a.path}, ${b.path}` : b.path }), { tip: '', path: '' });
};

/**
 * Sets `landing` on each run a landed lane carried whose own record does not read as landed, so a run that stopped and
 * was carried by a later run's landing (a guided run stacked on) is no longer open. A run landing now writes its own
 * after this.
 */
export const noteCarriedLandings = (git, main, lanes, runs, by, report) => {
  if (!landed(report)) return;
  for (const lane of lanes) {
    if (!lane.fixCommits.length || !holds(git, main, lane.fixCommits.at(-1))) continue;
    for (const run of runs.filter((r) => lane.carried.includes(r.n) && r.record && !landed(r.record.landing))) {
      const path = join(run.dir, 'record.json');
      writeJson(path, { ...JSON.parse(readFileSync(path, 'utf8')), landing: `landed with fix-${by}: ${report}` }, 1);
    }
  }
};

/** Puts `branch` back at `tip` when a landing that did not take it deleted or moved it, unless where it moved holds every
 *  change `tip` made since `main`: a capstone repair rebuilt it with a fix added, which landing alone needs too. */
export const restoreBranch = (git, branch, tip, main = 'main') => {
  try {
    const now = git('rev-parse', '--verify', '-q', `${branch}^{commit}`);
    if (now === tip) return;
    if (now && !git('cherry', now, tip, git('merge-base', main, tip)).split('\n').some((l) => l.startsWith('+'))) return;
  } catch { /* gone: put it back */ }
  try { git('branch', '-f', branch, tip); } catch { /* checked out somewhere: leave it */ }
};

/**
 * Lands `lanes` (`{ area, branch }`, each an area's newest fix branch; the first is `ctx`'s own) in one batch, then
 * deletes each area's fix branches `main` then holds.
 */
const landBranches = async ({ ctx, cfg, root, lanes, runs, say, onGate }) => {
  const setStage = ctx.setStage ?? (() => {});
  setStage('combining');
  const scour = scourCfgOf(cfg);
  const git = gitIn(root);
  const main = cfg.git.main;
  const [first] = lanes;
  const round = scour.names.branchOf(first.branch)?.round;
  if (round === undefined) throw new Error(`${first.branch} is not a scour fix branch`);
  const commit = git('merge-base', first.branch, main);
  const read = lanes.map(({ area, branch }) => {
    const base = git('merge-base', branch, main);
    const id = scour.names.idOf(branch);
    // A capstone repair rebuilds the branch from `commit` and this mbox, as it rebuilds a round's area branch.
    mkdirSync(join(ctx.nightDir, 'areas', id), { recursive: true });
    writeFileSync(join(ctx.nightDir, 'areas', id, 'fix.mbox'), `${git('format-patch', '--stdout', `${base}..${branch}`)}\n`);
    const fixCommits = git('rev-list', '--reverse', `${base}..${branch}`).split('\n').filter(Boolean);
    return { area, branch, id, base, round: scour.names.branchOf(branch)?.round, fixCommits, carried: runsIn(git, runs, area, branch, base) };
  });
  gitIn(ctx.frozen)('checkout', '--quiet', '--detach', commit);
  const land = { ...ctx, cfg: scour, root, round, commit, frozenTree: gitIn(ctx.frozen)('rev-parse', 'HEAD^{tree}') };
  // A guided group lands one branch for several areas: it merges once, and each area records its own runs.
  const merging = read.filter((r, i) => read.findIndex((x) => x.branch === r.branch) === i);
  const results = merging.map(({ id, fixCommits }) => ({ id, fixCommits }));
  for (const r of read) say(`land: ${r.branch}, ${r.fixCommits.length} commits from fix runs ${r.carried.join(', ')}, onto ${main}, for ${r.area}`);
  const label = read.map((r) => `scour fix ${r.carried.join(', ')} on ${r.area}`).join('; ');
  const report = await batchAndTest({
    cfg: scour, root, git, round, rounds: merging.map((r) => r.round), commit, date: new Date().toISOString().slice(0, 10), nightDir: ctx.nightDir,
    branches: merging.map((r) => r.branch), results, sweep: undefined, outcomes: {}, merge: true, say, setStep: () => {},
    // Ejecting stands in for the capstone repair unless the config asks for it (docs/scour.md "Ejecting").
    repair: verifyOf(cfg) && cfg.saturate.landRepair === 'capstone' ? capstoneRepairer(land, { root, results, laneOf: (id) => {
      const r = read.find((x) => x.id === id);
      return r ? { round: r.round, commit: r.base } : {};
    } }) : undefined,
    eject: cfg.saturate.landRepair === 'eject' && checksFor(land) ? createEjector(land, { root, round, lanes: merging.map(({ branch, area }) => ({ branch, area })) }) : undefined,
    resolve: cfg.conflicts?.repair ? conflictRepairer(land, { root }) : undefined,
    baseline: verifyOf(cfg) ? gateBaseline(land) : undefined,
    checks: firstGateUnchecked(checksFor(land), landPreflightFor(cfg, read, runs)),
    record: (tree, merged) => recordMerged(cfg, tree, read.filter((r) => merged.includes(r.branch)), runs),
    leftOut: null,
    lockLabel: label,
    cleanWaitMs: (cfg.saturate.landCleanWait ?? 0) * 1000,
    onGate,
    setStage,
  });
  noteCarriedLandings(git, main, read, runs, round, report);
  for (const { area } of read) {
    for (const b of fixBranchesOf(area, runs)) {
      try {
        git('merge-base', '--is-ancestor', b.branch, main);
        git('branch', '-D', b.branch);
      } catch { /* gone already, or not landed */ }
    }
  }
  say(`land: ${report}`);
  return report;
};
