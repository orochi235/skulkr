/**
 * How the eject step takes a blamed fix off its branch (docs/scour.md "Ejecting"). The commit is reverted alone where
 * it applies. A conflict only on files the commit added that `saturate.ejectDrop` matches, which a later commit edited
 * (a changeset retitled), is settled by deleting them. Where the revert still conflicts, because later fixes on the branch build on it, the commit and
 * every fix after it on the branch are reverted, so the branch lands what came before it (Mike, 2026-12-04: "land the
 * fucking branches").
 */
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';

/** Revert `shas` in order in `git`'s tree, uncommitted, settling conflicts on paths a reverted commit added that
 *  `drop` matches (a changeset), whose later edits only reword it. */
const revertAll = (git, shas, drop) => {
  for (const sha of shas) {
    try {
      git('revert', '--no-commit', sha);
      continue;
    } catch { /* settled below where it can be */ }
    const added = new Set(git('show', '--diff-filter=A', '--name-only', '--format=', sha).split('\n').filter(Boolean));
    const conflicted = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
    if (!conflicted.length || conflicted.some((f) => !added.has(f) || !drop?.test(f))) return false;
    for (const f of conflicted) git('rm', '-q', '-f', '--', f);
    git('revert', '--quit');
  }
  return true;
};

/** `c`'s branch's fix commits from `c` to its tip, newest first, leaving merges out. */
const tailOf = (git, c) => git('rev-list', '--no-merges', `${c.sha}^..${c.branch}`).split('\n').filter(Boolean);

/**
 * Reverts `c` on its branch, the revert naming why; answers `{ sha, reverted }`, the revert's sha and the commits it
 * took (`c`, or `c` and every fix after it), or null when neither applies.
 */
export const revertOn = (cfg, root, c, keys) => {
  const tree = addWorktree(root, `${cfg.naming.prefix}-eject-${c.sha.slice(0, 10)}`, c.branch, c.branch);
  const git = gitIn(tree);
  const why = `Ejected: ${keys[0]}${keys.length > 1 ? ` and ${keys.length - 1} more` : ''}`;
  const drop = cfg.saturate?.ejectDrop;
  const reset = () => {
    try { git('revert', '--abort'); } catch { /* nothing started */ }
    git('reset', '-q', '--hard', 'HEAD');
  };
  try {
    if (revertAll(git, [c.sha], drop)) {
      git('commit', '-q', '-m', `Revert "${c.subject}"\n\nThis reverts commit ${c.sha}.\n\n${why}`);
      return { sha: git('rev-parse', 'HEAD'), reverted: [c.sha] };
    }
    reset();
    const tail = tailOf(git, c);
    if (tail.length > 1 && revertAll(git, tail, drop)) {
      git('commit', '-q', '-m', `Revert "${c.subject}" and the ${tail.length - 1} fixes after it\n\nThese build on ${c.sha}, which would not revert alone:\n${tail.map((s) => `This reverts commit ${s}.`).join('\n')}\n\n${why}`);
      return { sha: git('rev-parse', 'HEAD'), reverted: tail };
    }
    reset();
    return null;
  } finally {
    removeWorktree(root, tree);
  }
};
