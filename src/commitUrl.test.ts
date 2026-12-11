import { describe, expect, it } from 'vitest';
import { commitUrlFor } from './commitUrl.mjs';

describe('commitUrlFor', () => {
  it('reads a GitHub remote in each form git writes it, an SSH host alias included', () => {
    for (const remote of ['git@github.com:o/r.git', 'https://github.com/o/r', 'ssh://git@github.com/o/r.git', 'git@pw.github.com:o/r.git\n']) {
      expect(commitUrlFor(remote)).toBe('https://github.com/o/r/commit/');
    }
  });
  it('answers null for a local path or another host', () => {
    expect(commitUrlFor('/Users/x/src/r')).toBeNull();
    expect(commitUrlFor('git@gitlab.com:o/r.git')).toBeNull();
  });
});
