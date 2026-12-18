/**
 * A guided fix run's batches (docs/scour.md "Guided fix runs"). A run takes every batch the plan makes, as `scour fix`
 * does, and the session works them one at a time: `--next` records the batch it finished and stacks the next one's
 * branch on that one's tip, so the last branch holds every fix and one `--land` lands them all.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { guidedChecksOf, guidedRuleOf } from './brief.mjs';
import { areaOf, withAreaEdited } from './fixRun.mjs';
import { guidedCostOf } from './guidedCost.mjs';
import { readJson, writeJson } from './json.mjs';
import { scourFindingsMarkdown } from './scourFix.mjs';
import { GUIDED, guideDefectsOf, guidedCommitsOf } from './scourGuideLog.mjs';
import { addGuideTree, jobDirOf } from './scourGuideRun.mjs';

/** The run directory's list of the run's batches, each `{ n, ids, defects }`, `defects` the ledger's with their `files`. */
export const PLANNED = 'guided-batches.json';

/** Run `run`'s batches as its lease lists them, `{ n, ids }` each: those `PLANNED` lists, else `guide`'s alone, as a
 *  run opened before runs took more than one batch has. */
export const leaseBatchesOf = (run, guide) => readJson(join(run.dir, PLANNED))?.map(({ n, ids }) => ({ n, ids })) ?? [{ n: guide.n, ids: guide.ids }];

/** Writes batch `b` (`{ n, defects }`, each defect with its `files`) of guided run `run` on `id`: its defects file, its
 *  `GUIDED` record over `branch` from `base` in worktree `tree`, and its log's first line. Answers the record. A guided
 *  group's area carries `group`, its areas' ids, read only as a flag, its defects file opening with `head`. */
export const writeGuideBatch = (cfg, run, id, b, { aliases, branch, base, tree, root, first, group = null, head = '' }) => {
  const guide = { area: id, aliases, n: b.n, ids: b.defects.map((d) => d.id), branch, base, tree, root, defects: b.defects.map((d) => ({ id: d.id, recurrent: d.recurrent, files: d.files })), ...(group ? { group } : {}) };
  const dir = jobDirOf(run, id, b.n);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'scour.md'), `${head}${guidedRuleOf(cfg)}${guidedChecksOf(cfg)}${scourFindingsMarkdown(b.defects)}`);
  writeJson(join(dir, GUIDED), guide, 1);
  writeFileSync(join(dir, 'fix.log'), `${first}\n`);
  return guide;
};

/** The line `scour drive <area> ask` writes in a guided job's `fix.log` for a defect its session leaves as a question. */
export const askLineFor = (id, what) => `skulkr: asks: ${id} ${what.replace(/\s+/g, ' ')}`;

/** The questions a guided job's session asked (`askLineFor`'s lines in `dir`'s `fix.log`), by defect id, the last ask
 *  of each standing. */
export const guidedAsksIn = (dir) => {
  const path = join(dir, 'fix.log');
  if (!existsSync(path)) return new Map();
  return new Map([...readFileSync(path, 'utf8').matchAll(/^skulkr: asks: (D\d+) (.*)$/gm)].map(([, id, what]) => [id, what]));
};

/** Each of `guide`'s defects' verdict from its branch's commits (`messages`, oldest first): `fixed` at the first commit
 *  naming it, else `question` where its session asked one (`asks`, `guidedAsksIn`'s), else `not fixed`, as a fixer's
 *  report line reads. */
export const guidedVerdictsOf = (guide, commits, asks = new Map()) => guide.ids.map((id) => {
  const by = commits.find((c) => guideDefectsOf(c.message, guide).includes(id));
  if (by) return { id, verdict: 'fixed', line: `[${id}] (scour): fixed ${by.sha} (guided)`, sha: by.sha };
  if (asks.has(id)) return { id, verdict: 'question', line: `[${id}] (scour): question (${asks.get(id)})`, sha: null };
  return { id, verdict: 'not fixed', line: `[${id}] (scour): not fixed (the guided session committed no fix for it)`, sha: null };
});

/** Records open guided run `open`'s current batch on its record, verdicts read from its branch and its cost from its
 *  fixer's transcript (`guidedCost.mjs`; subagent `agent`'s when named, null when none is found); answers the record
 *  written (without `finished`, `landing` and the stage its landing ended at, so a landing that went red lands again),
 *  the batch's verdicts and commits. */
export const recordGuideBatch = (open, { cfg, agent, env } = {}) => {
  const { guide } = open;
  const commits = guidedCommitsOf(guide);
  const verdicts = guidedVerdictsOf(guide, commits, guidedAsksIn(jobDirOf(open, guide.area, guide.n)));
  const started = Date.parse(open.record.guide.at ?? open.record.started);
  // A verify that passed at this tip (a landing gone red, landed again unchanged) stands; one at another tip is stale.
  const prior = areaOf(open.record, guide.area).batches.find((b) => b.n === guide.n)?.verify;
  const verify = prior?.tip && prior.tip.slice(0, 10) === commits.at(-1)?.sha ? prior : null;
  const batch = { n: guide.n, on: guide.base, defects: guide.defects, verdicts, commits: commits.length, branch: guide.branch, verify, repairs: 0, costUsd: batchCostOf(open, cfg, agent, env), minutes: (Date.now() - started) / 60_000, guided: true };
  const { finished: _finished, landing: _landing, stage: _stage, landingSince: _since, ...rest } = open.record;
  // A run taken over from its fixer keeps the batches the fixer finished.
  const record = withAreaEdited(rest, guide.area, (a) => ({ ...a, batches: [...a.batches.filter((b) => b.n !== guide.n), batch] }));
  writeJson(join(open.dir, 'record.json'), record, 1);
  return { record, verdicts, commits };
};

/** What open run `open`'s current batch's fixer cost, or null when unknown: a price missing for its model leaves it
 *  unknown rather than stopping the landing. */
const batchCostOf = (open, cfg, agent, env) => {
  if (!cfg?.claude?.prices) return null;
  try {
    return guidedCostOf({ guide: open.guide, jobDir: jobDirOf(open, open.guide.area, open.guide.n), guidedFile: GUIDED, prices: cfg.claude.prices, codexPrices: cfg.codex?.prices, agent, env });
  } catch (error) {
    if (agent) throw error;
    return null;
  }
};

/** The batch `PLANNED` lists after open run `open`'s current one; undefined at the last. */
export const nextBatchOf = (open) => {
  const planned = readJson(join(open.dir, PLANNED)) ?? [];
  return planned[planned.findIndex((p) => p.n === open.guide.n) + 1] ?? undefined;
};

/** `scour drive <area> --next`: records open run `open`'s batch and opens the next on a branch from its tip, in the
 *  same worktree; answers the new batch's `GUIDED` record. */
export const advanceGuide = (cfg, root, open, session) => {
  const { guide } = open;
  const next = nextBatchOf(open);
  if (!next) throw new Error(`batch ${guide.n} is guided fix ${open.n}'s last; \`skulkr scour drive ${guide.area} --land\` lands it`);
  const git = (tree, ...argv) => execFileSync('git', ['-C', tree, ...argv], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (existsSync(guide.tree) && git(guide.tree, 'status', '--porcelain')) throw new Error(`${guide.tree} has uncommitted changes; commit or discard them before \`--next\``);
  const { record } = recordGuideBatch(open, { cfg });
  const tip = git(root, 'rev-parse', `refs/heads/${guide.branch}`);
  const branch = `scour${open.n}-${guide.area}-b${next.n}`;
  // The same tree keeps its readied install; a missing one is made again.
  const tree = existsSync(guide.tree) ? (git(guide.tree, 'switch', '--quiet', '-C', branch, tip), guide.tree) : addGuideTree(cfg, root, open.n, tip, branch);
  const opened = writeGuideBatch(cfg, open, guide.area, next, { aliases: guide.aliases, branch, base: tip, tree, root, first: `skulkr: guided by ${session.label}` });
  writeJson(join(open.dir, 'record.json'), { ...record, guide: { n: next.n, at: new Date().toISOString() } }, 1);
  return opened;
};
