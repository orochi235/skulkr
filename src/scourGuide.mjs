/**
 * Guided fix runs, `skulkr scour guide <area>` (docs/scour.md "Guided fix runs"): a fix run whose fixer is the Claude
 * Code session running the command. Opening one claims a run and a branch as `scour fix` does and holds the area for
 * the session; the session commits on the branch's worktree, each commit's `Defect:` trailer naming what it fixed,
 * which is all the Scour page reads; `--land` records a verdict for each defect and lands the branch through the fix
 * landing, gate and all. No model job runs.
 */
import { execSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from './account.mjs';
import { addWorktree, removeWorktree } from './batch.mjs';
import { loggingSay } from './delveLive.mjs';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt, takeLease } from './lease.mjs';
import { freezeCommitOf, ledgerDirOf, ledgerOf } from './ledger.mjs';
import { claimFixRunIn, fixBatchesFor, landFixRun, scourFindingsMarkdown } from './scourFix.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { GUIDED, guidedCommitsOf, guidedDefectsOf } from './scourGuideLog.mjs';
import { filesOf } from './scourTriage.mjs';

export const GUIDE_USAGE = 'usage: skulkr scour guide <area> [--defects D1,… | --batch k] | guide <area> say "…" | guide <area> --land';

const lockOf = (cfg, id) => join(ledgerDirOf(cfg, id), 'lock');
const jobDirOf = (run, id, n) => join(run.dir, 'jobs', `${id}~b${n}`);
const treeNameOf = (cfg, n) => `${cfg.naming.prefix}-scour-guide${n}`;

/** Makes the guided run's worktree and readies it with the config's `setup.worktree`; answers its path. */
const addGuideTree = (cfg, root, n, ref, branch) => {
  const tree = addWorktree(root, treeNameOf(cfg, n), ref, branch);
  if (cfg.setup.worktree) execSync(cfg.setup.worktree, { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'] });
  return tree;
};

/** The guided run on `id` still open (no `finished` on its record), with its batch's `GUIDED` record; null for none. */
export const openGuidedRunOf = (cfg, id) => {
  // A landing gone red keeps it open, so the session can fix what failed and land again (Mike, 2026-12-02).
  const run = fixRunsIn(cfg).filter((r) => r.record?.guided && r.record.area === id
    && (!r.record.finished || String(r.record.landing ?? '').startsWith('red'))).at(-1);
  if (!run) return null;
  const guide = readJson(join(jobDirOf(run, id, run.record.guide.n), GUIDED));
  return guide ? { ...run, guide } : null;
};

/** Holds `id`'s ledger for the session whose Claude Code process is `pid`, as `scour next` does, for guided run `n`
 *  over `batch`: kept when this session holds it, taken when no live process does. */
const holdFor = (cfg, id, pid, n, batch, env) => {
  const held = leaseAt(lockOf(cfg, id));
  if (held?.pid === pid && heldAlive(held)) return;
  if (heldAlive(held)) throw new Error(`another skulkr scour is working on ${id} (pid ${held.pid})`);
  rmSync(lockOf(cfg, id), { force: true });
  const about = { saturate: id, does: 'fix', guided: true, configDir: configDir(), max: 1, jobs: `fix-${n}`, batches: [batch], session: env.CLAUDE_CODE_SESSION_ID ?? null, pid };
  if (!takeLease(lockOf(cfg, id), about)) throw new Error(`another skulkr scour is working on ${id}`);
};

/** The session's Claude Code pid from `env`; throws outside a session. */
const sessionPidOf = (env) => {
  const pid = Number(env.CLAUDE_PID);
  if (!(pid > 0)) throw new Error('scour guide makes the Claude Code session that runs it the fixer, and none is running this; run it from a session');
  return pid;
};

/** What `scour guide` tells the session of its run. */
const guideLines = (run, guide) => [
  `guided fix ${run.n} on ${guide.area}: ${guide.ids.join(' ')}`,
  `branch: ${guide.branch} at ${guide.base.slice(0, 10)}`,
  `worktree: ${guide.tree}`,
  `defects: ${join(jobDirOf(run, guide.area, guide.n), 'scour.md')}`,
  'commit each fix there with a `Defect: <id>` trailer; `skulkr scour guide <area> say "…"` for the Scour page; `--land` when done',
];

/** Opens a guided run on `id` over the batch `args` picks (`--defects`, `--batch`, else the plan's first), or takes back
 *  the open one; answers it. */
const openGuide = (cfg, root, id, args, say, env) => {
  const pid = sessionPidOf(env);
  const open = openGuidedRunOf(cfg, id);
  if (open) {
    if (args.defects !== undefined || args.batch !== undefined) throw new Error(`${id} has guided fix ${open.n} open; land it or \`skulkr scour halt ${id}\` first`);
    holdFor(cfg, id, pid, open.n, { n: open.guide.n, ids: open.guide.ids }, env);
    if (!existsSync(open.guide.tree)) addGuideTree(cfg, root, open.n, open.guide.branch, open.guide.branch);
    loggingSay(cfg, id, say, { keep: true })(`guided fix ${open.n}: taken up by session ${env.CLAUDE_CODE_SESSION_ID ?? `pid ${pid}`}`);
    for (const line of guideLines(open, open.guide)) say(line);
    return open;
  }
  const ledger = ledgerOf(cfg, id);
  if (!ledger) throw new Error(`${id} has no scour ledger`);
  const { plan, batches } = fixBatchesFor(cfg, root, id, ledger, args);
  if (batches.length === 0) throw new Error(`${id}: nothing to fix${plan.ask.length ? `; ${plan.ask.map((d) => d.id).join(', ')} to ask` : ''}`);
  const [b] = args.defects !== undefined || args.batch !== undefined ? batches : batches.slice(0, 1);
  if (args.batch !== undefined && batches.length > 1) throw new Error('scour guide takes one batch');
  const { n, runDir } = claimFixRunIn(cfg);
  const run = { n, dir: runDir };
  const ids = b.defects.map((d) => d.id);
  holdFor(cfg, id, pid, n, { n: b.n, ids }, env);
  const base = freezeCommitOf(cfg, root, cfg.git.main);
  const branch = `scour${n}-${id}-b${b.n}`;
  const tree = addGuideTree(cfg, root, n, base, branch);
  const guide = { area: id, n: b.n, ids, branch, base, tree, root, defects: b.defects.map((d) => ({ id: d.id, recurrent: d.recurrent, files: filesOf(d, ledger.files) })) };
  const dir = jobDirOf(run, id, b.n);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'scour.md'), scourFindingsMarkdown(b.defects));
  writeJson(join(dir, GUIDED), guide, 1);
  writeFileSync(join(dir, 'fix.log'), `skulkr: guided by Claude Code session ${env.CLAUDE_CODE_SESSION_ID ?? `pid ${pid}`}\n`);
  const record = { run: n, area: id, commit: base, on: cfg.git.main, ledgerCommit: ledger.commit, size: ids.length, guided: true, guide: { n: b.n }, started: new Date().toISOString(), batches: [] };
  writeJson(join(runDir, 'record.json'), record, 1);
  loggingSay(cfg, id, say)(`guided fix ${n} on ${id} at ${base.slice(0, 10)}: batch ${b.n}, ${ids.join(' ')}`);
  for (const line of guideLines(run, guide)) say(line);
  return { ...run, record, guide };
};

/** The open guided run on `id`, held by this session (taken back when its holder died); throws when there is none. */
const requireOwnGuide = (cfg, id, env) => {
  const pid = sessionPidOf(env);
  const open = openGuidedRunOf(cfg, id);
  if (!open) throw new Error(`${id} has no guided fix open; \`skulkr scour guide ${id}\` opens one`);
  holdFor(cfg, id, pid, open.n, { n: open.guide.n, ids: open.guide.ids }, env);
  return open;
};

/** `scour guide <area> say "…"`: a line for the live row, as a fixer's `skulkr: says:`. */
const sayGuide = (cfg, id, text, say, env) => {
  if (!text) throw new Error(GUIDE_USAGE);
  const open = requireOwnGuide(cfg, id, env);
  appendFileSync(join(jobDirOf(open, id, open.guide.n), 'fix.log'), `skulkr: says: ${text.replace(/\s+/g, ' ')}\n`);
  loggingSay(cfg, id, () => {}, { keep: true })(`says: ${text}`);
  return open;
};

/** Each of `guide`'s defects' verdict from its branch's commits (`messages`, oldest first): `fixed` at the first commit
 *  naming it, else `not fixed`, as a fixer's report line reads. */
export const guidedVerdictsOf = (guide, commits) => guide.ids.map((id) => {
  const by = commits.find((c) => guidedDefectsOf(c.message, guide.area, guide.ids).includes(id));
  return by
    ? { id, verdict: 'fixed', line: `[${id}] (scour): fixed ${by.sha} (guided)`, sha: by.sha }
    : { id, verdict: 'not fixed', line: `[${id}] (scour): not fixed (the guided session committed no fix for it)`, sha: null };
});

/** `scour guide <area> --land`: records the batch from its branch and lands it as a fix run's landing (`landFixRun`). */
const landGuide = async (cfg, runner, root, id, args, say, env) => {
  const open = requireOwnGuide(cfg, id, env);
  const { guide } = open;
  const commits = guidedCommitsOf(guide);
  if (commits.length === 0) throw new Error(`${guide.branch} has no commits; \`skulkr scour halt ${id}\` drops the run`);
  const verdicts = guidedVerdictsOf(guide, commits);
  const started = Date.parse(open.record.started);
  const batch = { n: guide.n, on: guide.base, defects: guide.defects, verdicts, commits: commits.length, branch: guide.branch, verify: null, repairs: 0, costUsd: 0, minutes: (Date.now() - started) / 60_000, guided: true };
  const { finished: _finished, landing: _landing, ...record } = open.record;
  writeJson(join(open.dir, 'record.json'), { ...record, batches: [batch] }, 1);
  const tell = loggingSay(cfg, id, say, { keep: true });
  tell(`guided fix ${open.n}: ${verdicts.filter((v) => v.verdict === 'fixed').length} of ${verdicts.length} fixed in ${commits.length} commits on ${guide.branch}; landing`);
  // The landing works in its own trees; the session's would hold the branch checked out.
  removeWorktree(root, guide.tree);
  rmSync(lockOf(cfg, id), { force: true });
  return landFixRun(cfg, runner, root, id, open, args, say, { again: Boolean(open.record.finished) });
};

/** `scour halt <area>` on a guided run: drops it, its branch kept and its defects open again. */
export const dropGuide = (cfg, root, id, say) => {
  const open = openGuidedRunOf(cfg, id);
  if (!open) throw new Error(`${id} has no guided fix open`);
  const held = leaseAt(lockOf(cfg, id));
  if (held?.landing && heldAlive(held)) throw new Error(`${id}'s guided fix is landing; there is nothing left to drop`);
  if (existsSync(open.guide.tree)) removeWorktree(root, open.guide.tree);
  writeJson(join(open.dir, 'record.json'), { ...open.record, dropped: true, finished: new Date().toISOString() }, 1);
  if (held?.guided) rmSync(lockOf(cfg, id), { force: true });
  loggingSay(cfg, id, say, { keep: true })(`guided fix ${open.n}: dropped; ${open.guide.branch} kept`);
  return open;
};

/** `skulkr scour guide …`, `env` being the one Claude Code gives the commands it runs. */
export const scourGuide = (cfg, runner, root, words, args, say, env = process.env) => {
  const [id, verb, ...text] = words;
  if (!id || (verb !== undefined && verb !== 'say')) throw new Error(GUIDE_USAGE);
  if (verb === 'say') return sayGuide(cfg, id, text.join(' '), say, env);
  if (args.land) return landGuide(cfg, runner, root, id, args, say, env);
  return openGuide(cfg, root, id, args, say, env);
};
