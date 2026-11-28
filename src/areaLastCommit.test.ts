import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { lastCommitsFor } from './areaLastCommit.mjs';
import { gitIn } from './batch.mjs';
import { resolveConfig } from './config.mjs';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const scratch = () => { const d = mkdtempSync(join(tmpdir(), 'skulkr-lastcommit-')); dirs.push(d); return d; };

const repo = () => {
  const root = scratch();
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  const commit = (file: string, when: string) => {
    writeFileSync(join(root, file), when);
    git('add', file);
    execAt(git, when);
  };
  return { root, git, commit };
};
const execAt = (git: ReturnType<typeof gitIn>, when: string) => {
  process.env.GIT_COMMITTER_DATE = when;
  process.env.GIT_AUTHOR_DATE = when;
  try { git('commit', '-q', '-m', when); } finally { delete process.env.GIT_COMMITTER_DATE; delete process.env.GIT_AUTHOR_DATE; }
};

describe('lastCommitsFor', () => {
  it('answers each area its newest commit on main, and follows main as it moves', () => {
    const { root, commit } = repo();
    const cfg = resolveConfig({ name: 't', state: scratch() });
    commit('a.ts', '2026-11-01T10:00:00Z');
    commit('b.ts', '2026-11-02T10:00:00Z');
    commit('a.ts', '2026-11-03T10:00:00Z');
    const areas = [{ id: 'x', files: ['a.ts'] }, { id: 'y', files: ['b.ts'] }, { id: 'gone', files: ['c.ts'] }];
    const first = lastCommitsFor(cfg, root, areas);
    expect(Date.parse(first.x)).toBe(Date.parse('2026-11-03T10:00:00Z'));
    expect(Date.parse(first.y)).toBe(Date.parse('2026-11-02T10:00:00Z'));
    expect(first.gone).toBeNull();
    commit('b.ts', '2026-11-04T10:00:00Z');
    const later = lastCommitsFor(cfg, root, areas.slice(0, 2));
    expect(Date.parse(later.y)).toBe(Date.parse('2026-11-04T10:00:00Z'));
    expect(Date.parse(later.x)).toBe(Date.parse('2026-11-03T10:00:00Z'));
    expect(Object.keys(JSON.parse(readFileSync(join(cfg.state, 'scour', 'last-commits.json'), 'utf8')).at)).toEqual(['x', 'y']);
  });

  it('walks the history once when many areas are new', () => {
    const { root, commit } = repo();
    const cfg = resolveConfig({ name: 't', state: scratch() });
    for (let i = 0; i < 25; i++) commit(`f${i}.ts`, `2026-11-01T10:${String(i).padStart(2, '0')}:00Z`);
    const at = lastCommitsFor(cfg, root, Array.from({ length: 25 }, (_, i) => ({ id: `a${i}`, files: [`f${i}.ts`] })));
    expect(Date.parse(at.a7)).toBe(Date.parse('2026-11-01T10:07:00Z'));
  });
});
