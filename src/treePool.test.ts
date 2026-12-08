import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { SPARES } from './treePool.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), 'skulkr-pool-'));
  dirs.push(root);
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'one');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
  const first = git('rev-parse', 'HEAD');
  writeFileSync(join(root, 'a.txt'), 'two');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'two');
  return { root, git, first, second: git('rev-parse', 'HEAD') };
};

describe('spare worktrees', () => {
  it('makes the next tree from a removed one, at its own commit and branch, with nothing left from before', () => {
    const { root, git, first, second } = repo();
    const a = addWorktree(root, 'a', second);
    writeFileSync(join(a, 'stray.txt'), 'x');
    removeWorktree(root, a);
    expect(existsSync(a)).toBe(false);
    expect(existsSync(join(root, '.worktrees/.spare-0'))).toBe(true);
    const b = addWorktree(root, 'b', first, 'topic');
    expect(existsSync(join(root, '.worktrees/.spare-0'))).toBe(false);
    expect(readFileSync(join(b, 'a.txt'), 'utf8')).toBe('one');
    expect(existsSync(join(b, 'stray.txt'))).toBe(false);
    expect(gitIn(b)('rev-parse', '--abbrev-ref', 'HEAD')).toBe('topic');
    expect(git('worktree', 'list')).toContain(b);
  });

  it(`keeps at most ${SPARES} spares, deleting a tree removed past them`, () => {
    const { root, second } = repo();
    const trees = Array.from({ length: SPARES + 1 }, (_, i) => addWorktree(root, `t${i}`, second));
    for (const t of trees) removeWorktree(root, t);
    for (const t of trees) expect(existsSync(t)).toBe(false);
    expect(existsSync(join(root, `.worktrees/.spare-${SPARES - 1}`))).toBe(true);
    expect(existsSync(join(root, `.worktrees/.spare-${SPARES}`))).toBe(false);
  });
});
