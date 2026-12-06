import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { holdsChanges } from './scourCycles.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('holdsChanges', () => {
  it("reads a branch main took under new commit ids as held, and one with a change main lacks as not", () => {
    const root = mkdtempSync(join(tmpdir(), 'skulkr-cycles-'));
    dirs.push(root);
    const git = gitIn(root);
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'skulkr@example.invalid');
    git('config', 'user.name', 'skulkr');
    const put = (file: string, text: string) => {
      writeFileSync(join(root, file), text);
      git('add', file);
      git('commit', '-q', '-m', file);
    };
    put('base.txt', 'base');
    git('checkout', '-q', '-b', 'fix');
    put('a.txt', 'a');
    const tip = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    put('other.txt', 'other');
    expect(holdsChanges(git, 'main', tip)).toBe(false);
    // The landing rewrites the branch onto main: the same change, a new id.
    git('cherry-pick', tip);
    expect(git('rev-parse', 'HEAD')).not.toBe(tip);
    expect(holdsChanges(git, 'main', tip)).toBe(true);
  });
});
