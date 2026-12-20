import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { baselineShell } from './jobs.mjs';
import { resolveConfig } from './config.mjs';
import { movedOnMainIn } from './repair.mjs';
import { withMainMerged } from './scourFix.mjs';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** A repository on `main` with `a.test.ts` and `b.ts`; answers its dir and a git runner. */
const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-main-moved-'));
  dirs.push(dir);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  const commit = (files: Record<string, string>, message: string) => {
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    git('add', '-A'); git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit };
};

describe("a failure main changed since the run's tree", () => {
  it("is main's when its commits do not touch the file, and the area's when they do or main left it alone", () => {
    const { dir, git, commit } = repo();
    const cut = commit({ 'a.test.ts': 'broken', 'b.ts': '1' }, 'cut');
    git('checkout', '-qb', 'fix');
    const tip = commit({ 'b.ts': '2' }, 'the fixer');
    git('checkout', '-q', 'main');
    commit({ 'a.test.ts': 'fixed' }, 'main fixes the test');
    const ctx = { frozen: dir, commit: tip, cfg: { git: { main: 'main' } } };
    expect(movedOnMainIn(ctx, ['a.test.ts', 'b.ts'], ['b.ts'])).toEqual(['a.test.ts']);
    expect(movedOnMainIn(ctx, ['a.test.ts'], ['a.test.ts'])).toEqual([]);
    expect(movedOnMainIn(ctx, ['a.test.ts'], [])).toEqual([]);
    expect(movedOnMainIn({ ...ctx, commit: cut }, ['b.ts'], ['x.ts'])).toEqual([]);
  });
});

describe('withMainMerged', () => {
  it("merges main into a tip it moved past, and leaves the tip where main has not moved or conflicts", () => {
    const { dir, git, commit } = repo();
    commit({ 'a.test.ts': 'broken', 'b.ts': '1' }, 'cut');
    git('checkout', '-qb', 'fix');
    const tip = commit({ 'b.ts': '2' }, 'the fixer');
    git('checkout', '-q', 'main');
    expect(withMainMerged(dir, 'main', tip)).toBe(tip);
    const fixed = commit({ 'a.test.ts': 'fixed' }, 'main fixes the test');
    const merged = withMainMerged(dir, 'main', tip);
    expect(git('rev-parse', `${merged}^1`, `${merged}^2`).split('\n')).toEqual([tip, fixed]);
    expect(git('show', `${merged}:a.test.ts`)).toBe('fixed');
    git('checkout', '-q', 'main');
    commit({ 'b.ts': '3' }, 'main changes b too');
    expect(withMainMerged(dir, 'main', tip)).toBe(tip);
    expect(git('status', '--porcelain')).toBe('');
  });
});

describe('the frozen-tree check', () => {
  it("runs the config's baseline command over the failing files where it gives one, else the verify command", () => {
    const shell = (verify: object) => baselineShell(resolveConfig({ checks: { verify } }));
    expect(shell({ command: 'verify-all {files}', baseline: { command: 'only-tests {files}' } })).toContain('only-tests');
    expect(shell({ command: 'verify-all {files}', baseline: { command: 'only-tests {files}' } })).not.toContain('verify-all');
    expect(shell({ command: 'verify-all {files}' })).toContain('verify-all');
  });
});
