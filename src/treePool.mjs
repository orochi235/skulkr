/**
 * Spare worktrees: a removed tree kept under `.worktrees/` and checked out again for the next one, so a new tree
 * writes only the files that differ between two commits rather than the whole checkout (Mike, 2026-12-07: four
 * landings' fresh 30,000-file checkouts kept fseventsd and Spotlight pegging the machine running the round).
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The most spare trees a checkout keeps; a tree removed past it is deleted. */
export const SPARES = 4;

const spareAt = (root, k) => join(root, '.worktrees', `.spare-${k}`);

/** Spotlight skips a folder holding this file; the trees are scratch, and indexing each checkout cost a core. */
const NEVER_INDEX = '.metadata_never_index';

const quiet = (git, ...args) => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};

/**
 * `path` made a worktree at `ref` (on `branch`, reset to `ref`, when given) from a spare, answering whether it did.
 * A spare is claimed by an exclusive `mkdir`, so two runs never take the same one. A spare that will not move or
 * check out is deleted, and the caller makes a fresh tree.
 */
export const takeSpare = (gitIn, root, path, ref, branch) => {
  mkdirSync(join(root, '.worktrees'), { recursive: true });
  writeFileSync(join(root, '.worktrees', NEVER_INDEX), '');
  for (let k = 0; k < SPARES; k++) {
    const spare = spareAt(root, k);
    if (!existsSync(spare)) continue;
    const claim = `${spare}.claim`;
    try {
      mkdirSync(claim);
    } catch {
      continue;
    }
    try {
      if (!existsSync(spare)) continue;
      if (!quiet(gitIn(root), 'worktree', 'move', '--force', spare, path)) {
        dropTree(gitIn, root, spare);
        continue;
      }
      const git = gitIn(path);
      if (quiet(git, 'checkout', '-q', '-f', ...(branch ? ['-B', branch] : ['--detach']), ref) && quiet(git, 'clean', '-qffdx')) return true;
      dropTree(gitIn, root, path);
    } finally {
      rmSync(claim, { recursive: true, force: true });
    }
  }
  return false;
};

/**
 * The tree at `path` kept as a spare where there is room, detached so its branch can be deleted or checked out
 * elsewhere; answers whether it was kept.
 */
export const keepSpare = (gitIn, root, path) => {
  if (!existsSync(path) || path.includes(`${join('.worktrees', '.spare-')}`)) return false;
  for (let k = 0; k < SPARES; k++) {
    const spare = spareAt(root, k);
    const claim = `${spare}.claim`;
    if (existsSync(spare)) continue;
    try {
      mkdirSync(claim);
    } catch {
      continue;
    }
    try {
      if (existsSync(spare)) continue;
      return quiet(gitIn(path), 'checkout', '-q', '-f', '--detach') && quiet(gitIn(root), 'worktree', 'move', '--force', path, spare);
    } finally {
      rmSync(claim, { recursive: true, force: true });
    }
  }
  return false;
};

/** A tree deleted outright, as a tree was before spares. */
export const dropTree = (gitIn, root, path) => {
  quiet(gitIn(root), 'worktree', 'remove', '--force', path);
  rmSync(path, { recursive: true, force: true });
  quiet(gitIn(root), 'worktree', 'prune');
};
