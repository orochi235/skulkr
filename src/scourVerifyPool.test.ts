import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from './config.mjs';
import { createVerifyPool, provenMbox } from './scourVerifyPool.mjs';
import { dealVerdict, pooledShell } from './scourVerifyPoolRun.mjs';
import { verdictIn } from './verify.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), 'skulkr-vpool-'));
  dirs.push(d);
  return d;
};
const write = (dir: string, files: Record<string, string>) => {
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
};

const member = (id: string, files: string[], root: string) => ({ id, area: id, files, to: join(root, id), commit: 'c', tip: 't' });
const RED = { ok: false, exit: 1, why: '1 of 3 test files failed', counts: { failed: 1, passed: 2, total: 3 }, failedFiles: ['b/y.test.ts'], log: ' FAIL  b/y.test.ts > z\n' };

describe('dealVerdict', () => {
  it('gives every member the passing verdict, each with its own files', () => {
    const root = scratch();
    const ms = [member('a', ['a/x.ts'], root), member('b', ['b/y.ts'], root)];
    const got = dealVerdict({ ok: true, exit: 0, log: ' Test Files  3 passed (3)', failedFiles: [] }, ms, root, { reach: () => ({ files: new Set(), packages: new Set() }) });
    expect(got).toEqual({ a: { dir: join(root, 'a') }, b: { dir: join(root, 'b') } });
    expect(verdictIn(join(root, 'a'))).toMatchObject({ ok: true, files: ['a/x.ts'] });
  });

  it('sends the member a failing file reaches to verify alone, and passes the rest', () => {
    const root = scratch();
    const ms = [member('a', ['a/x.ts'], root), member('b', ['b/y.ts'], root)];
    const reach = (f: string) => ({ files: new Set([f, 'b/y.ts']), packages: new Set() });
    const got = dealVerdict(RED, ms, root, { reach });
    expect(got.b).toEqual({ solo: expect.stringContaining('b/y.test.ts') });
    expect(got.a).toEqual({ dir: join(root, 'a') });
    expect(verdictIn(join(root, 'a'))).toMatchObject({ ok: true });
  });

  it('sends everyone alone for a failure laid at no member, or one no test file explains', () => {
    const root = scratch();
    const ms = [member('a', ['a/x.ts'], root), member('b', ['b/y.ts'], root)];
    const none = () => ({ files: new Set<string>(), packages: new Set<string>() });
    expect(Object.values(dealVerdict(RED, ms, root, { reach: none })).every((r: any) => r.solo)).toBe(true);
    const odd = { ...RED, failedFiles: [], counts: undefined, why: 'exited 1' };
    expect(Object.values(dealVerdict(odd, ms, root, { reach: none })).every((r: any) => r.solo)).toBe(true);
  });
});

describe('pooledShell', () => {
  it('probes each member on its own tip and passes the proof along', () => {
    const cfg = resolveConfig({ name: 'p', runner: 'local', checks: { verify: { command: 'run {files}', gui: { command: 'gui', probe: 'list --changed {base}' } } } });
    const shell = pooledShell(cfg, [{ tip: 'aaa', commit: 'c1', files: [] }, { tip: 'bbb', commit: 'c2', files: [] }], { proven: true });
    expect(shell).toContain('VERIFY_PROVEN=1');
    expect(shell).toContain('git checkout -q -f --detach bbb');
    expect(shell).toContain('VERIFY_BASE=c2 ');
    expect(shell).toContain(".skulkr/out/members/1/gui.exit");
    expect(pooledShell(cfg, [{ tip: 'aaa', commit: 'c1', files: [] }], { gui: true })).not.toContain('checkout -q -f');
  });
});

describe('provenMbox', () => {
  it('holds only when the proof names the last commit and nothing was left uncommitted', () => {
    const d = scratch();
    const sha = 'f'.repeat(40);
    write(d, { 'fix.mbox': `From ${'e'.repeat(40)} x\nFrom ${sha} x\n`, 'checks.passed': `${sha}\n`, 'uncommitted.txt': '' });
    expect(provenMbox(join(d, 'fix.mbox'))).toBe(true);
    write(d, { 'uncommitted.txt': ' M a.ts\n' });
    expect(provenMbox(join(d, 'fix.mbox'))).toBe(false);
  });
});

/** A repository with two fixes on its first commit, each as an mbox. */
const repo = () => {
  const root = scratch();
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  write(root, { 'a.ts': 'a\n', 'b.ts': 'b\n', 'b.test.ts': "import './b';\n", '.gitignore': '.worktrees/\n' });
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const base = git('rev-parse', 'HEAD');
  const mboxes = ['a', 'b'].map((f) => {
    git('checkout', '-q', '--detach', base);
    write(root, { [`${f}.ts`]: `${f} fixed\n` });
    git('commit', '-q', '-am', `fix ${f}`);
    const out = join(scratch(), 'fix.mbox');
    writeFileSync(out, git('format-patch', '--stdout', `${base}..HEAD`));
    return out;
  });
  git('checkout', '-q', 'main');
  return { root, base, mboxes };
};

describe('createVerifyPool', () => {
  it('runs two members asking at once as one verify over both their files', async () => {
    const { root, base, mboxes } = repo();
    const state = scratch();
    const cfg = resolveConfig({ name: 'p', runner: 'local', state, checks: { verify: { command: 'run {files}' } } });
    const jobs: any[] = [];
    const ctxOf = (n: number) => ({
      cfg, root, commit: base, base, frozen: root, frozenTree: 't', identity: {}, nightDir: join(state, `fix-${n}`), budget: {},
      say: () => {}, usage: () => {}, refuse: () => {}, acquire: async () => ({ node: 'here', release: () => {} }),
      runner: { run: async (job: any) => { jobs.push(job); write(job.to, { 'verify.exit': '0', 'verify.log': ' Test Files  2 passed (2)' }); return { status: 0 }; } },
    });
    const solo = async () => { throw new Error('went solo'); };
    const pool = createVerifyPool({ hold: 0, lanes: 1 }, { solo, pollMs: 20 });
    const [a, b] = await Promise.all([1, 2].map((n) => pool.verify(ctxOf(n), { id: `x${n}~b1` }, mboxes[n - 1], { label: 'fix' })));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].env.VERIFY_EXTRA.split(' ').sort()).toEqual(['a.ts', 'b.ts']);
    expect(a).toMatchObject({ ok: true, files: ['a.ts'] });
    expect(b).toMatchObject({ ok: true, files: ['b.ts'] });
    expect(readFileSync(join(state, 'fix-1', 'jobs', 'x1~b1', 'verify-fix-pool.log'), 'utf8')).toContain('waiting in the verify pool');
    expect(readdirSync(join(state, 'scour', 'verify-pool', 'plain', 'requests'))).toEqual([]);
    expect(existsSync(join(root, '.worktrees')) ? readdirSync(join(root, '.worktrees')).filter((f) => !f.startsWith('.spare-') && f !== '.metadata_never_index') : []).toEqual([]);
  });

  it('passes the member a red pool\'s failure does not reach and sends the other alone', async () => {
    const { root, base, mboxes } = repo();
    const state = scratch();
    const cfg = resolveConfig({ name: 'p', runner: 'local', state, checks: { verify: { command: 'run {files}' } } });
    const ctxOf = (n: number) => ({
      cfg, root, commit: base, base, frozen: root, frozenTree: 't', identity: {}, nightDir: join(state, `fix-${n}`), budget: {},
      say: () => {}, usage: () => {}, refuse: () => {}, acquire: async () => ({ node: 'here', release: () => {} }),
      runner: { run: async (job: any) => { write(job.to, { 'verify.exit': '1', 'verify.log': ' FAIL  b.test.ts > b\n Test Files  1 failed | 1 passed (2)' }); return { status: 0 }; } },
    });
    const alone: string[] = [];
    const pool = createVerifyPool({ hold: 0, lanes: 1 }, { solo: async (_c: any, area: any) => { alone.push(area.id); return { ok: false }; }, pollMs: 20 });
    const [a, b] = await Promise.all([1, 2].map((n) => pool.verify(ctxOf(n), { id: `x${n}~b1` }, mboxes[n - 1], { label: 'fix' })));
    expect(a).toMatchObject({ ok: true });
    expect(b).toEqual({ ok: false });
    expect(alone).toEqual(['x2~b1']);
  });

  it('sends a member asking alone to verify alone', async () => {
    const { root, base, mboxes } = repo();
    const state = scratch();
    const cfg = resolveConfig({ name: 'p', runner: 'local', state, checks: { verify: { command: 'run {files}' } } });
    const ctx = { cfg, root, commit: base, nightDir: join(state, 'fix-1'), say: () => {} };
    const pool = createVerifyPool({ hold: 0, lanes: 1 }, { solo: async () => ({ ok: true, alone: true }), pollMs: 20 });
    expect(await pool.verify(ctx, { id: 'x~b1' }, mboxes[0], { label: 'fix' })).toEqual({ ok: true, alone: true });
  });
});
