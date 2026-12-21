/**
 * `skulkr scour drive <area> --take` (docs/scour.md "Taking over a fix run"): the area's live fix run becomes a guided
 * run under its own number. The batch its fixer was working on becomes the guided batch, on the branch the fixer's
 * commits so far are fetched to; the batches it finished stay on its record, and those it never started are open again.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { loggingSay } from './delveLive.mjs';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { ledgerOf } from './ledger.mjs';
import { guidedRuleOf } from './brief.mjs';
import { defectsBatchOf, fixBatchesFor, scourFindingsMarkdown } from './scourFix.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { areaOf } from './fixRun.mjs';
import { GUIDED } from './scourGuideLog.mjs';
import { addGuideTree, guideLines, holdFor, jobDirOf, lockOf, requireSession } from './scourGuideRun.mjs';
import { aliasesFor, formerIdsIn } from './scourIds.mjs';
import { filesOf } from './scourFixPlan.mjs';

const signal = (pid, sig) => {
  try {
    process.kill(pid, sig);
  } catch { /* already gone */ }
};

const isAncestor = (dir, a, b) => {
  try {
    execFileSync('git', ['-C', dir, 'merge-base', '--is-ancestor', a, b], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** The local runner's pool tree held by the process `pid`, with its lease; null when it holds none, as when its job
 *  runs on the fleet. */
const treeHeldBy = (cfg, pid) => {
  const pool = join(cfg.state, 'trees');
  if (!existsSync(pool)) return null;
  for (const name of readdirSync(pool).filter((f) => f.endsWith('.lease'))) {
    const held = leaseAt(join(pool, name));
    if (held?.pid === pid && heldAlive(held)) return { dir: join(pool, name.replace(/\.lease$/, '')), held };
  }
  return null;
};

/** Where the run's next batch starts, as `scour fix` stacks them: the newest batch whose branch verified, else the
 *  commit the run began on. */
const batchBaseOf = (git, record, id) => {
  const sound = areaOf(record, id).batches.filter((b) => b.branch && b.verify?.ok !== false).at(-1);
  return sound ? git('rev-parse', `${sound.branch}^{commit}`) : record.commit;
};

const waitForExit = async (lease, ms) => {
  for (const until = Date.now() + ms; heldAlive({ pid: lease.pid, at: lease.at }); ) {
    if (Date.now() > until) throw new Error(`fix run pid ${lease.pid} did not stop within ${ms / 1000}s`);
    await new Promise((r) => setTimeout(r, 250));
  }
};

/**
 * Stops the fix run `lease` names, keeping what its fixer committed: the fixer's process group is frozen while its
 * tree's `HEAD` is fetched to `branch`, then the run is told to stop, which takes the fixer down with it. Answers the
 * commits kept and the paths the fixer left uncommitted.
 */
const stopKeeping = async (cfg, root, lease, base, branch, waitMs) => {
  const git = gitIn(root);
  const tree = treeHeldBy(cfg, lease.pid);
  const group = tree?.held.group;
  let kept = 0;
  let loose = [];
  if (group) signal(-group, 'SIGSTOP');
  try {
    const head = tree ? gitIn(tree.dir)('rev-parse', 'HEAD') : null;
    if (head && isAncestor(tree.dir, base, head)) {
      git('fetch', '--no-tags', '-q', tree.dir, `+${head}:refs/heads/${branch}`);
      kept = Number(git('rev-list', '--count', `${base}..${branch}`));
      const paths = (...args) => gitIn(tree.dir)(...args, '--', '.', ':!.skulkr').split('\n').filter(Boolean);
      loose = [...paths('diff', '--name-only', 'HEAD'), ...paths('ls-files', '-o', '--exclude-standard')];
    } else git('branch', '-f', branch, base);
  } finally {
    signal(lease.pid, 'SIGTERM');
    if (group) signal(-group, 'SIGCONT');
  }
  await waitForExit(lease, waitMs);
  return { kept, loose, local: Boolean(tree) };
};

/** `scour drive <area> --take`: the area's live fix run, its fixer stopped, as a guided run this session holds. */
export const takeOverFixRun = async (cfg, root, id, say, env, { waitMs = 90_000 } = {}) => {
  const self = requireSession(env);
  const lease = leaseAt(lockOf(cfg, id));
  if (!heldAlive(lease) || lease.does !== 'fix' || lease.guided) throw new Error(`${id} has no fix run going to take over`);
  if (lease.landing) throw new Error(`${id}'s fix run is landing; let it land`);
  const n = Number(/^fix-(\d+)$/.exec(lease.jobs ?? '')?.[1]);
  const run = fixRunsIn(cfg).find((r) => r.n === n);
  if (!run?.record) throw new Error(`${id}'s fix run has no record to take over`);
  const done = areaOf(run.record, id)?.batches.length ?? 0;
  const batch = lease.batches?.[done];
  if (!batch) throw new Error(`fix ${n} on ${id} has finished its batches and lands next; let it land`);
  const ledger = ledgerOf(cfg, id);
  const { plan } = fixBatchesFor(cfg, root, id, ledger, { dry: true });
  const { defects } = defectsBatchOf(plan, batch.ids);
  const git = gitIn(root);
  const base = batchBaseOf(git, run.record, id);
  const branch = `scour${n}-${id}-b${batch.n}`;
  const { kept, loose, local } = await stopKeeping(cfg, root, lease, base, branch, waitMs);

  const at = new Date().toISOString();
  const session = self.label;
  const by = self.id ?? `pid ${self.pid}`;
  const { finished: _f, stopped: _s, halted: _h, landing: _l, stage: _st, landingSince: _ls, ...stopped } = readJson(join(run.dir, 'record.json'));
  const record = { ...stopped, guided: true, guide: { n: batch.n, at }, takenOver: { at, by, fixerCommits: kept } };
  writeJson(join(run.dir, 'record.json'), record, 1);
  holdFor(cfg, id, self, n, lease.batches.slice(0, done + 1));
  const tree = addGuideTree(cfg, root, n, branch, branch);
  const guide = { area: id, aliases: aliasesFor(formerIdsIn(cfg, root), id), n: batch.n, ids: batch.ids, branch, base, tree, root, defects: defects.map((d) => ({ id: d.id, recurrent: d.recurrent, files: filesOf(d, ledger.files) })) };
  const dir = jobDirOf(run, id, batch.n);
  writeFileSync(join(dir, 'scour.md'), `${guidedRuleOf(cfg)}${scourFindingsMarkdown(defects)}`);
  writeJson(join(dir, GUIDED), guide, 1);
  appendFileSync(join(dir, 'fix.log'), `skulkr: taken over by ${session}, keeping the fixer's ${kept} commits\n`);
  const left = lease.batches.length - done - 1;
  loggingSay(cfg, id, say, { keep: true })(`fix ${n} on ${id}: taken over by ${session} at batch ${batch.n}, keeping the fixer's ${kept} commits${left > 0 ? `; ${left} batches not started stay open` : ''}`);
  if (!local) say('its fixer held no tree on this machine, so none of its commits were kept');
  if (loose.length) say(`the fixer left ${loose.length} paths uncommitted, not kept: ${loose.join(', ')}`);
  for (const line of guideLines({ n, dir: run.dir }, guide)) say(line);
  return { ...run, record, guide };
};
