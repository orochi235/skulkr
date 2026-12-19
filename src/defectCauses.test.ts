import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { causesCommand, withTodos } from './causesCommand.mjs';
import { causesDue } from './causesDue.mjs';
import { resolveConfig } from './config.mjs';
import { causesFrom, readCauses } from './defectCauses.mjs';

const PIN = { name: 'Pins hold an index', what: 'A pin stores an index.', change: 'Derive it.' };
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `d-${String(from + i).padStart(2, '0')}`);
const under = (cause: string, list: string[]) => Object.fromEntries(list.map((id) => [id, cause]));

describe('causesFrom', () => {
  it('keeps a new cause with enough defects, and puts nothing under a thinner or undefined one', () => {
    const asked = ids(1, 7);
    const reply = `Here: ${JSON.stringify({
      new: { 'pin-index': PIN, thin: PIN },
      defects: { ...under('pin-index', ids(1, 3)), ...under('thin', ids(4, 5)), 'd-06': 'never-defined', 'd-99': 'pin-index' },
    })}`;
    const got = causesFrom(reply, asked, {});
    expect(Object.keys(got.causes)).toEqual(['pin-index']);
    expect(got.read).toEqual({ ...under('pin-index', ids(1, 3)), 'd-04': null, 'd-05': null, 'd-06': null, 'd-07': null });
  });

  it('never rewrites a known cause, and puts a single defect under one', () => {
    const got = causesFrom(JSON.stringify({ new: { 'pin-index': { ...PIN, name: 'other' } }, defects: { 'd-01': 'pin-index' } }), ['d-01'], { 'pin-index': PIN });
    expect(got).toEqual({ causes: {}, read: { 'd-01': 'pin-index' } });
  });

  it('refuses a reply with no defects, so its batch is not taken as read', () => {
    expect(() => causesFrom('{}', ['d-01'], {})).toThrow('no `defects`');
  });
});

describe('skulkr causes', () => {
  let root: string;
  let cfg: any;
  let out: string[];
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = (subject: string) => {
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', subject);
    return git('rev-parse', 'HEAD');
  };
  const defects = (area: string, list: string[], at: string, status = 'fixed') =>
    writeFileSync(join(root, `.skulkr/defects/${area}.jsonl`), list.map((id) => JSON.stringify({ id, area, claim: `claim ${id}`, status, first: { commit: at } })).join('\n'));
  const run = (args: string[], ask?: any) => causesCommand(cfg, root, args, { print: (l: string) => out.push(l), ask, today: '2026-12-19' });
  const pins = (_cfg: unknown, prompt: string) => {
    const asked = [...prompt.matchAll(/^(d-\d+) \|/gm)].map((m) => m[1]);
    return { costUsd: 0.25, reply: JSON.stringify({ new: prompt.includes('- pin-index:') ? {} : { 'pin-index': PIN }, defects: under('pin-index', asked) }) };
  };
  let base: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'skulkr-causes-'));
    git('init', '-q', '-b', 'main');
    base = commit('base');
    mkdirSync(join(root, '.skulkr/defects'), { recursive: true });
    cfg = resolveConfig({ state: join(root, 'state'), record: { dir: '.skulkr' }, causes: { min: 4, todo: 'TODO.md', every: 3 } } as any);
    out = [];
    defects('a', ids(1, 3), base);
    defects('b', ids(4, 5), base, 'open');
    defects('c', ids(6, 6), base, 'dismissed');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reads every area once, leaving out dismissed defects, and lists what recurs', () => {
    expect(causesDue(cfg, root)).toBe(5);
    expect(run(['--read'], pins)).toBe(0);
    expect(causesDue(cfg, root)).toBe(0);
    run([]);
    expect(out.join('\n')).toMatch(/5 +2 +2 +pin-index: Pins hold an index \(not filed\)/);
    run(['--read'], () => { throw new Error('asked again'); });
    expect(out.at(-1)).toContain('0 read, 0 left');
  });

  it('keeps a failed batch unread and exits 1', () => {
    expect(run(['--read'], () => ({ reply: 'sorry', costUsd: 0.1 }))).toBe(1);
    expect(readCauses(cfg).read).toEqual({});
  });

  it('files a recurring cause once, open defects first', () => {
    run(['--read'], pins);
    writeFileSync(join(root, 'TODO.md'), '# To do\n\n- other\n');
    run(['--file']);
    const filed = readFileSync(join(root, 'TODO.md'), 'utf8');
    expect(filed).toContain('# To do\n\n- other\n\n## Recurring causes, from skulkr\n\n- **[scour] Pins hold an index** (`pin-index`): 5 defects in 2 areas, 2 open.');
    expect(filed).toContain('Defects: d-04, d-05, d-01');
    run(['--file']);
    expect(readFileSync(join(root, 'TODO.md'), 'utf8')).toBe(filed);
  });

  it('counts a cause as back only for defects found on code that holds its fix', () => {
    run(['--read'], pins);
    const fix = commit('derive pins');
    run(['--done', 'pin-index', '--in', fix]);
    run([]);
    expect(out.join('\n')).toContain('(fixed 2026-12-19)');
    defects('d', ['d-10'], commit('later'));
    run(['--read'], pins);
    run([]);
    expect(out.at(-2)).toContain(`CAME BACK: 1 defect since ${fix.slice(0, 10)}`);
  });
});

it('adds to-dos under the heading there already, ahead of the section after it', () => {
  const text = withTodos('# T\n', ['- one']);
  expect(withTodos(`${text}\n## After\n`, ['- two'])).toBe('# T\n\n## Recurring causes, from skulkr\n\n- two\n- one\n\n## After\n');
});
