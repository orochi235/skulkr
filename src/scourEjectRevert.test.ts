import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { revertOn } from './scourEjectRevert.mjs';
import { project } from './scourTestKit.ts';

const commitIn = (cwd: string, files: Record<string, string>, message: string) => {
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), body);
  }
  execFileSync('git', ['add', '.'], { cwd });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message], { cwd });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
};

/** A branch `b` whose fix `bad` is followed by `later`'s files; answers the project and `bad`'s commit. */
const branchWith = (bad: Record<string, string>, later: Record<string, string>) => {
  const p = project();
  p.git('checkout', '-qb', 'b');
  commitIn(p.root, { 'src/a.ts': 'a' }, 'fix a\n\nDefect: D1');
  const sha = commitIn(p.root, bad, 'fix b\n\nDefect: D2');
  commitIn(p.root, later, 'fix c\n\nDefect: D3');
  p.git('checkout', '-q', 'main');
  return { p, c: { sha, branch: 'b', subject: 'fix b' } };
};

describe('revertOn', () => {
  it('reverts a fix whose changeset a later commit edited, deleting the changeset', () => {
    const { p, c } = branchWith({ 'src/bad.ts': 'bad', '.changeset/x.md': 'long title' }, { '.changeset/x.md': 'short' });
    const got = revertOn(p.cfg, p.root, c, ['k']);
    expect(got?.reverted).toEqual([c.sha]);
    const files = p.git('ls-tree', '-r', '--name-only', 'b');
    expect(files).not.toContain('src/bad.ts');
    expect(files).not.toContain('.changeset/x.md');
    expect(files).toContain('src/a.ts');
  });

  it('reverts the fixes after one that would not revert alone, so the branch keeps what came before it', () => {
    const { p, c } = branchWith({ 'src/bad.ts': 'bad' }, { 'src/bad.ts': 'bad, built on' });
    const tip = p.git('rev-parse', 'b');
    const got = revertOn(p.cfg, p.root, c, ['k']);
    expect(got?.reverted).toEqual([tip, c.sha]);
    expect(p.git('ls-tree', '-r', '--name-only', 'b')).not.toContain('src/bad.ts');
    expect(p.git('ls-tree', '-r', '--name-only', 'b')).toContain('src/a.ts');
    const body = p.git('log', '-1', '--format=%B', 'b');
    expect(body).toMatch(/^Revert "fix b" and the 1 fixes after it/);
    expect(body).toContain(`This reverts commit ${tip}.`);
    expect(body).toContain(`This reverts commit ${c.sha}.`);
  });
});
