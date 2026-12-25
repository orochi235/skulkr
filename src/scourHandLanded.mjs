/**
 * `skulkr scour land --hand [--dry]`: records the fix runs a person landed by hand. A run that stops at ready
 * (`--ready`) leaves its branch for the repository's own batching, and a merge made that way writes no record: its
 * run reads as open, and its defects as unfixed, after `main` holds every fix. This finds each run whose branch
 * `main` holds but whose landing does not read as landed, sets its landing to `main merged <sha> by hand` (`sha` the
 * first commit on `main`'s first-parent line that holds the branch) and its `landedAt` to that commit's time, and commits the runs' records, their areas'
 * ledgers and the registry as a landing would (`commitFixRecord`), fast-forwarding `main`. It never pushes: the
 * person who landed the fixes pushes them. docs/scour.md "Landing" is its documentation.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addWorktree, fastForwardMain, gitIn, removeWorktree, tryGit } from './batch.mjs';
import { writeJson } from './json.mjs';
import { waitForMerge } from './runs.mjs';
import { landed } from './scourCycles.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { clearStaleLocks } from './scourGuideList.mjs';
import { commitFixRecord } from './scourLand.mjs';

/** The runs of `runs` whose branch `main` holds and whose landing does not read as landed: `{ run, sha }` each. */
export const handLandedRunsOf = (cfg, root, runs = fixRunsIn(cfg)) => {
  const git = gitIn(root);
  const main = cfg.git.main;
  return runs.flatMap((run) => {
    if (!run.branch || !run.record || landed(run.record.landing)) return [];
    if (!tryGit(git, 'rev-parse', '-q', '--verify', `refs/heads/${run.branch}`).ok) return [];
    if (!tryGit(git, 'merge-base', '--is-ancestor', run.branch, main).ok) return [];
    const line = git('rev-list', '--first-parent', '--ancestry-path', `${run.branch}..${main}`).split('\n').filter(Boolean);
    // An empty line means `main` is the branch's tip itself.
    return [{ run, sha: (line.at(-1) ?? git('rev-parse', run.branch)).slice(0, 10) }];
  });
};

/** Each found run as a line: its number, branch, and the commit that landed it. */
const lineOf = ({ run, sha }) => `fix-${run.n} ${run.branch} landed at ${sha}`;

/**
 * Records every hand-landed run (`handLandedRunsOf`) on `main`, holding the merge lock; with `dry`, only lists them.
 * Answers what happened, a sentence.
 * @param {(line: string) => void} [say]
 */
export const recordHandLandings = async (cfg, root, { dry = false } = {}, say = () => {}) => {
  const found = handLandedRunsOf(cfg, root);
  for (const f of found) say(`land --hand: ${lineOf(f)}`);
  if (found.length === 0) {
    if (!dry) clearStaleLocks(cfg);
    return 'no hand-landed fix run is unrecorded';
  }
  if (dry) return `${found.length} hand-landed fix run(s) to record`;
  const release = await waitForMerge(cfg.state, { saturate: 'hand landings' }, { say, prefix: 'land --hand' });
  const branch = `${cfg.naming.prefix}-scour-hand`;
  const tree = addWorktree(root, branch, cfg.git.main, branch);
  let keep = false;
  try {
    const git = gitIn(root);
    for (const { run, sha } of found) {
      const path = join(run.dir, 'record.json');
      // When `main` took it, as a landing's own `landedAt` is when its landing ended.
      const landedAt = new Date(git('show', '-s', '--format=%cI', sha)).toISOString();
      writeJson(path, { ...JSON.parse(readFileSync(path, 'utf8')), landing: `main merged ${sha} by hand`, landedAt, stage: 'landed' }, 1);
    }
    // Read again, so each record committed carries the landing just written.
    const ns = new Set(found.map((f) => f.run.n));
    const runs = fixRunsIn(cfg).filter((r) => ns.has(r.n));
    const areas = [...new Set(runs.flatMap((r) => r.areas.map((a) => a.area)))];
    const { tip } = commitFixRecord(cfg, tree, { runs, areas });
    const result = fastForwardMain(root, tip, cfg.git.main);
    const what = `${found.length} hand-landed fix run(s) on ${areas.length} area(s)`;
    if (result.startsWith('not')) {
      keep = true;
      return `recorded ${what} on ${branch}, ${result}`;
    }
    // The session that opened a guided run may hold its areas still.
    clearStaleLocks(cfg);
    return `recorded ${what}; ${result}`;
  } finally {
    removeWorktree(root, tree);
    if (!keep) tryGit(gitIn(root), 'branch', '-D', branch);
    release();
  }
};
