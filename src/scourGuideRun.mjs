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
/** Batch `n` of area `id`'s job directory in `run`, under the directory its area keeps (an old group member's own). */
export const jobDirOf = (run, id, n) => join(run.areas?.find((a) => a.area === id)?.dir ?? run.dir, 'jobs', `${id}~b${n}`);
export const treeNameOf = (cfg, n) => `${cfg.naming.prefix}-scour-guide${n}`;

/** Makes the guided run's worktree and readies it with the config's `setup.worktree`; answers its path. */
export const addGuideTree = (cfg, root, n, ref, branch) => {
  const tree = addWorktree(root, treeNameOf(cfg, n), ref, branch);
  if (cfg.setup.worktree) {
    try {
      execSync(cfg.setup.worktree, { cwd: tree, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 1 << 28 });
    } catch (e) {
      // Its words go in the error, which is kept where a caller's stderr is not.
      throw new Error(`setup.worktree failed in ${tree} (${e.status === null ? e.signal ?? e.message : `exit ${e.status}`}): ${String(e.stderr ?? '').trim() || 'it printed nothing to stderr'}`, { cause: e });
    }
  }
  return tree;
};

/** Holds `id`'s ledger for `session` (`requireSession`), as `scour next` does, for guided run `n` over `batches`
 *  (`{ n, ids }` each): kept when this session holds it, taken when no live process does, or when `force` (`--take`). */
export const holdFor = (cfg, id, session, n, batches, { force = false } = {}) => {
  const { pid } = session;
  const held = leaseAt(lockOf(cfg, id));
  if (held?.pid === pid && heldAlive(held)) return;
  if (heldAlive(held) && !force) throw new Error(`another skulkr scour is working on ${id} (pid ${held.pid})`);
  rmSync(lockOf(cfg, id), { force: true });
  const about = { saturate: id, does: 'fix', guided: true, configDir: configDir(), max: batches.length, jobs: `fix-${n}`, batches, session: session.id, agent: session.kind, pid };
  if (!takeLease(lockOf(cfg, id), about)) throw new Error(`another skulkr scour is working on ${id}`);
};

/** The Claude Code or Codex session running this (`agentSessionOf`); throws outside one. */
export const requireSession = (env) => {
  const session = agentSessionOf(env);
  if (!session) throw new Error('scour drive makes the Claude Code or Codex session that runs it the fixer, and none is running this; run it from one');
  return session;
};

/** What `scour drive` tells the session of its run, `later` the batches after this one. */
export const guideLines = (run, guide, later = []) => [
  `guided fix ${run.n} on ${guide.area}: ${guide.ids.join(' ')}`,
  `branch: ${guide.branch} at ${guide.base.slice(0, 10)}`,
  `worktree: ${guide.tree}`,
  `defects: ${join(jobDirOf(run, guide.area, guide.n), 'scour.md')}`,
  'use `skulkr scour drive commit <area> --defects D1,… --message "…" <file>…` to commit fixes',
  'use `skulkr scour drive <area> say "…"` for the Scour page',
  later.length
    ? `then \`--next\` for batch ${later[0].n} (${later.map((b) => b.ids.length).reduce((a, b) => a + b, 0)} defects in ${later.length} batches left), and \`--land\` after the last`
    : '`--land` when done',
];
