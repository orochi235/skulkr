import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guidedBaseOf } from './scourGuideVerify.mjs';
import { project } from './scourTestKit.ts';

describe('the base a guided branch is verified from', () => {
  it("is the batch's own base, or the main a branch merged, so only the branch's commits are replayed", () => {
    const { root, git } = project();
    const commit = (file: string) => {
      writeFileSync(join(root, 'src', file), `export const v = '${file}';\n`);
      git('add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file);
    };
    const on = git('rev-parse', 'main');
    git('checkout', '-q', '-b', 'scour9-src-b1');
    commit('fix.ts');
    expect(guidedBaseOf(git, on, git('rev-parse', 'HEAD'), 'main')).toBe(on);
    git('checkout', '-q', 'main');
    commit('later.ts');
    const merged = git('rev-parse', 'main');
    git('checkout', '-q', 'scour9-src-b1');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-edit', 'main');
    commit('after.ts');
    const tip = git('rev-parse', 'HEAD');
    expect(guidedBaseOf(git, on, tip, 'main')).toBe(merged);
    expect(git('rev-list', '--no-merges', '--count', `${merged}..${tip}`)).toBe('2');
  });
});
