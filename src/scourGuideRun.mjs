/**
 * What opening a guided fix run (`scourGuide.mjs`) and taking over a live fix run (`scourTakeover.mjs`) share: where a
 * guided run keeps its batch and worktree, and its hold on the area for the session.
 */
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from './account.mjs';
import { agentSessionOf } from './agentSession.mjs';
import { addWorktree } from './batch.mjs';
import { heldAlive, leaseAt, takeLease } from './lease.mjs';
import { ledgerDirOf } from './ledger.mjs';

export const lockOf = (cfg, id) => join(ledgerDirOf(cfg, id), 'lock');
export const jobDirOf = (run, id, n) => join(run.dir, 'jobs', `${id}~b${n}`);
export const treeNameOf = (cfg, n) => `${cfg.naming.prefix}-scour-guide${n}`;

/** Makes the guided run's worktree and readies it with the config's `setup.worktree`; answers its path. */
export const addGuideTree = (cfg, root, n, ref, branch) => {
  const tree = addWorktree(root, treeNameOf(cfg, n), ref, branch);
  if (cfg.setup.worktree) execSync(cfg.setup.worktree, { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'] });
  return tree;
};

/** Holds `id`'s ledger for `session` (`requireSession`), as `scour next` does, for guided run `n` over `batch`: kept
 *  when this session holds it, taken when no live process does. */
export const holdFor = (cfg, id, session, n, batch) => {
  const { pid } = session;
  const held = leaseAt(lockOf(cfg, id));
  if (held?.pid === pid && heldAlive(held)) return;
  if (heldAlive(held)) throw new Error(`another skulkr scour is working on ${id} (pid ${held.pid})`);
  rmSync(lockOf(cfg, id), { force: true });
  const about = { saturate: id, does: 'fix', guided: true, configDir: configDir(), max: 1, jobs: `fix-${n}`, batches: [batch], session: session.id, agent: session.agent, pid };
  if (!takeLease(lockOf(cfg, id), about)) throw new Error(`another skulkr scour is working on ${id}`);
};

/** The Claude Code or Codex session running this (`agentSessionOf`); throws outside one. */
export const requireSession = (env) => {
  const session = agentSessionOf(env);
  if (!session) throw new Error('scour guide makes the Claude Code or Codex session that runs it the fixer, and none is running this; run it from one');
  return session;
};

/** What `scour guide` tells the session of its run. */
export const guideLines = (run, guide) => [
  `guided fix ${run.n} on ${guide.area}: ${guide.ids.join(' ')}`,
  `branch: ${guide.branch} at ${guide.base.slice(0, 10)}`,
  `worktree: ${guide.tree}`,
  `defects: ${join(jobDirOf(run, guide.area, guide.n), 'scour.md')}`,
  'commit each fix there with a `Defect: <id>` trailer; `skulkr scour guide <area> say "…"` for the Scour page; `--land` when done',
];
