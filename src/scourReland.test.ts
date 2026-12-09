import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { resolveConfig } from './config.mjs';
import { redGateFor, repairRedLanding } from './scourReland.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), 'skulkr-reland-'));
  dirs.push(d);
  return d;
};
const write = (dir: string, files: Record<string, string>) => {
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
};

const BRANCH = 'scour9-x-b1';
const PASSING = { 'verify.exit': '0', 'verify.log': ' Test Files  3 passed (3)', 'verify.files': 'src/a.ts' };
const FAILING = { 'verify.exit': '1', 'verify.log': ' FAIL  src/a.test.ts > works\n Test Files  1 failed | 2 passed (3)', 'verify.files': 'src/a.ts' };
const reply = JSON.stringify({ type: 'result', is_error: false, result: 'fixed', total_cost_usd: 1 });

/** A checkout whose fix branch `BRANCH` broke `src/a.ts`, a frozen tree beside it, a red gate's log, and the mbox a
 *  repair adding one commit on the branch would hand back. */
const landing = () => {
  const root = scratch();
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'skulkr@example.invalid');
  git('config', 'user.name', 'skulkr');
  const put = (files: Record<string, string>, message: string) => {
    write(join(root, 'src'), files);
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  put({ 'a.ts': 'ok', 'a.test.ts': "import './a';" }, 'base');
  const base = git('rev-parse', 'HEAD');
  git('checkout', '-q', '-b', BRANCH);
  put({ 'a.ts': 'broken' }, 'fix x\n\nDefect: D1');
  const tip = git('rev-parse', 'HEAD');
  put({ 'a.ts': 'repaired' }, 'repair x');
  const repaired = git('format-patch', '--stdout', `${base}..HEAD`);
  git('reset', '-q', '--hard', tip);
  git('checkout', '-q', 'main');
  const frozen = join(scratch(), 'frozen');
  git('worktree', 'add', '-q', '--detach', frozen, 'main');
  const log = join(scratch(), 'gate.log');
  writeFileSync(log, 'fleet-fail: core src/a.test.ts :: a > works\n FAIL  src/a.test.ts > a > works\nAssertionError: broken\n');
  return { root, git, base, tip, frozen, log, repaired };
};

/** A fix run's context whose runner answers each job with the next files queued for its step. */
const harness = (l: ReturnType<typeof landing>, queued: Record<string, Record<string, string>[]>) => {
  const jobs: { task: string }[] = [];
  const said: string[] = [];
  const ctx = {
    cfg: resolveConfig({ checks: { verify: { command: 'run {files}' } }, gate: { name: 'test', command: ['true'], failPrefix: 'fleet-fail:' } }),
    round: 'scour fix 9', frozen: l.frozen, nightDir: scratch(), commit: l.base, base: l.base, frozenTree: 't', identity: {},
    budget: { fix: 15 }, say: (s: string) => said.push(s), usage: () => {}, refuse: () => {},
    acquire: async () => ({ node: 'studio', release: () => {} }),
    runner: {
      run: async (job: { task: string; to: string }) => {
        jobs.push(job);
        const step = job.task.split('-').at(-1)!;
        write(job.to, { ...queued[step]!.shift()!, ...(step === 'repair' ? { exit: '0', 'claude.json': reply } : {}) });
        return { status: 0 };
      },
    },
  };
  return { ctx, jobs, said };
};

describe('a red landing', () => {
  it("repairs its branch for the last gate's failures and, its verify passing, puts the repair on the branch", async () => {
    const l = landing();
    const h = harness(l, { repair: [{ ...PASSING, 'fix.mbox': l.repaired }] });
    const got = await repairRedLanding(h.ctx, { root: l.root, id: 'x', branch: BRANCH, red: { log: l.log, red: true, merged: [BRANCH] }, attempt: 1 });
    expect(got).toMatchObject({ attempt: 1, failures: 1, ok: true, commits: 1 });
    expect(l.git('log', '--format=%s', `main..${BRANCH}`).split('\n')).toEqual(['repair x', 'fix x']);
    const brief = readFileSync(join(l.frozen, '.skulkr/in/x~reland-1/repair.md'), 'utf8');
    expect(brief).toContain('src/a.test.ts');
    // The frozen tree is back where the run left it.
    expect(gitIn(l.frozen)('rev-parse', 'HEAD')).toBe(l.base);
  });

  it('leaves the branch as it was when the repair fails its verify', async () => {
    const l = landing();
    const h = harness(l, { repair: [{ ...FAILING, 'fix.mbox': l.repaired }], verify: [{ 'verify.exit': '0', 'verify.log': ' Test Files  1 passed (1)' }] });
    const got = await repairRedLanding(h.ctx, { root: l.root, id: 'x', branch: BRANCH, red: { log: l.log, red: true, merged: [BRANCH] }, attempt: 1 });
    expect(got).toMatchObject({ ok: false, why: "its repair's verify failed" });
    expect(l.git('rev-parse', BRANCH)).toBe(l.tip);
  });

  it('repairs from the last gate that tested the branch and failed', () => {
    const gates = [{ log: 'a', red: true, merged: ['b', 'r'] }, { log: 'b', red: true, merged: ['r'] }, { log: 'c', red: false, merged: ['b'] }];
    expect(redGateFor(gates, 'b')?.log).toBe('a');
    expect(redGateFor(gates, 'q')).toBeNull();
  });
});
