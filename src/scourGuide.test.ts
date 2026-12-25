import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commitsIn, liveScourOf } from './delveLive.mjs';
import { writeLedger } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { bump, bumpsOf } from './scourBumps.mjs';
import { fixQueueOf, writeFixQueue } from './scourFixQueue.mjs';
import { fixShelfOf } from './scourFixStatus.mjs';
import { openGuidedRunOf } from './scourGuide.mjs';
import { aliasesOf, commitLinesOf, guidedCommittedAtIn, guidedDefectsOf } from './scourGuideLog.mjs';
import { fixingRunner, project, scratch } from './scourTestKit.ts';

let fleetWas: string | undefined;
beforeEach(() => {
  fleetWas = process.env.SKULKR_FLEET;
  process.env.SKULKR_FLEET = scratch();
});
afterEach(() => {
  if (fleetWas === undefined) delete process.env.SKULKR_FLEET;
  else process.env.SKULKR_FLEET = fleetWas;
});

const env = { CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session-1' };

/** A project whose `src` ledger holds three defects, a passing gate, and no remote to push to. */
const guidable = () => {
  const p = project();
  Object.assign(p.cfg.gate, { command: ['true'], cwd: 'root' });
  p.cfg.git.push = false;
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/x.ts:${k}`, sightings: [1] });
  writeLedger(p.cfg, { area: 'src', commit: p.git('rev-parse', 'main'), files: ['src/x.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: [1, 2, 3].map(defect) });
  const guide = (...argv: string[]) => {
    const said: string[] = [];
    return saturateCommand(p.cfg, fixingRunner().runner, p.root, ['drive', ...argv], (l: string) => said.push(l), { env }).then((r: any) => ({ r, said }));
  };
  const commit = (tree: string, file: string, message: string) => {
    writeFileSync(join(tree, 'src', file), `export const y = ${Math.random()};\n`);
    execFileSync('git', ['add', '.'], { cwd: tree });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message], { cwd: tree });
  };
  return { ...p, guide, commit };
};

describe('skulkr scour drive', () => {
  it('opens a fix run held by the session, shown live, its stages read from the branch', async () => {
    const { cfg, git, guide, commit } = guidable();
    const { r, said } = await guide('src', '--defects', 'D1,D2');
    expect(said).toContain('branch: scour1-src-b1 at ' + git('rev-parse', 'main').slice(0, 10));
    expect(r.record).toMatchObject({ guided: true, areas: [{ area: 'src', batches: [] }] });
    expect(existsSync(r.guide.tree)).toBe(true);
    const live = liveScourOf(cfg, 'src');
    expect(live).toMatchObject({ does: 'fix', guided: true, max: 1, batches: [{ n: 1, ids: ['D1', 'D2'] }], spentUsd: null });
    const ledger = JSON.parse(readFileSync(join(cfg.state, 'scour', 'src', 'ledger.json'), 'utf8'));
    expect(fixShelfOf(cfg, ledger, undefined, {}, new Map(), live!.batches)!.statuses).toMatchObject({ D1: { stage: 'analyzing' }, D2: { stage: 'analyzing' } });

    await guide('src', 'say', 'taking up D1');
    expect(guidedCommittedAtIn(join(r.dir, 'jobs', 'src~b1'))).toBeNull();
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: src D1');
    expect(Date.now() - guidedCommittedAtIn(join(r.dir, 'jobs', 'src~b1'))!).toBeLessThan(60_000);
    const shelf = fixShelfOf(cfg, ledger, undefined, {}, new Map(), live!.batches)!;
    expect(shelf.statuses).toMatchObject({ D1: { stage: 'written' }, D2: { stage: 'analyzing' } });
    expect(commitsIn(join(r.dir, 'jobs', 'src~b1'))).toEqual({ done: 1, of: 2 });
    expect(liveScourOf(cfg, 'src')!.jobs[0].line).toBe('skulkr: says: taking up D1');
  });

  it('commits explicit paths with batch trailers and leaves unrelated staged files alone', async () => {
    const { git, guide } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    const tree = r.guide.tree;
    writeFileSync(join(tree, 'src', 'fixed.ts'), 'export const fixed = true;\n');
    writeFileSync(join(tree, 'src', 'other.ts'), 'export const other = true;\n');
    execFileSync('git', ['add', 'src/other.ts'], { cwd: tree });
    await expect(guide('commit', 'src', '--defects', 'D2', '--message', 'Fix one', 'src/fixed.ts')).rejects.toThrow('D2 is not in');
    await expect(guide('commit', 'src', '--defects', 'D1', '--message', 'Fix one', 'src')).rejects.toThrow('individual file');
    await guide('commit', 'src', '--defects', 'D1', '--message', 'Fix one', 'src/fixed.ts');
    expect(git('log', '-1', '--format=%B', r.guide.branch)).toBe('Fix one\n\nDefect: src D1');
    expect(git('show', '--format=', '--name-only', r.guide.branch)).toBe('src/fixed.ts');
    expect(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: tree, encoding: 'utf8' }).trim()).toBe('src/other.ts');
  });

  it("readies the worktree it makes with the config's `setup.worktree`, on opening and on taking the run back up", async () => {
    const { cfg, guide } = guidable();
    cfg.setup.worktree = 'echo ready >> readied';
    const { r } = await guide('src');
    expect(readFileSync(join(r.guide.tree, 'readied'), 'utf8')).toBe('ready\n');
    execFileSync('git', ['worktree', 'remove', '--force', r.guide.tree], { cwd: r.guide.root });
    await guide('src');
    expect(readFileSync(join(r.guide.tree, 'readied'), 'utf8')).toBe('ready\n');
  });

  it('says why a worktree it could not ready failed, in the words of its `setup.worktree`', async () => {
    const { cfg, guide } = guidable();
    // A `setup` of its own: every test's project shares one.
    cfg.setup = { ...cfg.setup, worktree: 'echo "no package.json in packages/x" >&2; exit 3' };
    await expect(guide('src')).rejects.toThrow(/setup\.worktree.*exit 3.*no package\.json in packages\/x/s);
  });

  it('takes the run back up in a later call, and refuses another batch while it is open', async () => {
    const { guide } = guidable();
    const first = await guide('src', '--defects', 'D1');
    const again = await guide('src');
    expect(again.r.n).toBe(first.r.n);
    await expect(guide('src', '--defects', 'D2')).rejects.toThrow('has guided fix 1 open');
  });

  it('hands an open guided run to this session at `--take` while another live session holds it', async () => {
    const { cfg, guide } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    const lock = join(cfg.state, 'scour', 'src', 'lock');
    writeFileSync(lock, JSON.stringify({ ...JSON.parse(readFileSync(lock, 'utf8')), pid: process.ppid, session: 'session-0' }));
    await expect(guide('src')).rejects.toThrow('another skulkr scour is working on src');
    const { r: taken } = await guide('src', '--take');
    expect(taken.n).toBe(r.n);
    expect(JSON.parse(readFileSync(lock, 'utf8'))).toMatchObject({ pid: process.pid, session: 'session-1', guided: true });
  });

  it('refuses an area another live process holds', async () => {
    const { cfg, guide } = guidable();
    mkdirSync(join(cfg.state, 'scour', 'src'), { recursive: true });
    writeFileSync(join(cfg.state, 'scour', 'src', 'lock'), JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), does: 'delve' }));
    await expect(guide('src')).rejects.toThrow('another skulkr scour is working on src');
  });

  it('lands through the gate with a verdict per defect from the commits', async () => {
    const { cfg, git, guide, commit } = guidable();
    const { r } = await guide('src', '--defects', 'D1,D2');
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: D1');
    const { r: record } = await guide('src', '--land');
    expect(record.landing).toMatch(/^main fast-forwarded/);
    expect(git('show', 'main:src/a.ts')).toContain('export const y');
    expect(record.areas[0].batches[0].verdicts.map((v: any) => [v.id, v.verdict])).toEqual([['D1', 'fixed'], ['D2', 'not fixed']]);
    expect(record.finished).toBeTruthy();
    expect(record.relanded).toBeUndefined();
    expect(liveScourOf(cfg, 'src')).toBeNull();
    expect(existsSync(r.guide.tree)).toBe(false);
  });

  it('stays open when its landing goes red, so the session can fix the branch and land again, leaving the fix queue and its bump once it lands', async () => {
    const { cfg, git, guide, commit } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: D1');
    bump(cfg, 'fix', ['src']);
    writeFixQueue(cfg, ['src']);
    Object.assign(cfg.gate, { command: ['false'] });
    const { r: red } = await guide('src', '--land');
    expect(red.landing).toMatch(/^left out: scour1-src-b1 is not in main; red:/);
    expect(bumpsOf(cfg).fix).toEqual(['src']);
    const { r: again } = await guide('src');
    expect(existsSync(again.guide.tree)).toBe(true);
    Object.assign(cfg.gate, { command: ['true'] });
    const { r: green } = await guide('src', '--land');
    expect(green.landing).toMatch(/^main fast-forwarded/);
    expect(green.relanded).toBeTruthy();
    await expect(guide('src', '--land')).rejects.toThrow('has no guided fix open');
    expect([bumpsOf(cfg).fix, fixQueueOf(cfg)]).toEqual([[], []]);
    expect(git('show', 'main:src/a.ts')).toContain('export const y');
  });

  it('verifies the guided commits before the landing waits for the merge lock, and refuses to land them failing', async () => {
    const { cfg, root, git, guide, commit } = guidable();
    cfg.checks = { verify: { command: 'run {files}' } };
    let exit = '1';
    const verified: string[] = [];
    const { runner: fixing } = fixingRunner();
    const runner = {
      ...fixing,
      run: async (job: { to: string; task: string }, opts: { cwd: string }) => {
        if (!/verify/.test(job.task)) return fixing.run(job, opts);
        verified.push(job.task);
        mkdirSync(job.to, { recursive: true });
        writeFileSync(join(job.to, 'exit'), '0');
        writeFileSync(join(job.to, 'verify.exit'), exit);
        writeFileSync(join(job.to, 'verify.log'), exit === '0' ? 'ok\n' : 'check:proto-index: 1 new site\n');
        return { status: 0 };
      },
    };
    const land = () => {
      const said: string[] = [];
      return saturateCommand(cfg, runner, root, ['drive', 'src', '--land'], (l: string) => said.push(l), { env }).then((r: any) => ({ r, said }));
    };
    const { r } = await guide('src', '--defects', 'D1');
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: D1');
    const before = git('rev-parse', 'main');
    const { r: refused, said } = await land();
    expect(said.join('\n')).toMatch(/land: not started, the guided commits fail their verify/);
    expect(refused.landing).toBeUndefined();
    expect(refused.areas[0].batches[0].verify).toMatchObject({ ok: false });
    expect(git('rev-parse', 'main')).toBe(before);
    expect(openGuidedRunOf(cfg, 'src')).not.toBeNull();

    const { r: again } = await guide('src');
    expect(existsSync(again.guide.tree)).toBe(true);
    commit(again.guide.tree, 'b.ts', 'read the field as an own key\n\nDefect: D1');
    exit = '0';
    const tip = git('rev-parse', 'scour1-src-b1');
    const { r: green } = await land();
    expect(green.landing).toMatch(/^main fast-forwarded/);
    expect(green.areas[0].batches[0].verify).toMatchObject({ ok: true, tip });
    expect(verified).toHaveLength(2);
  });

  it("lands what the config's gate.fit commits on the batch before the gate, saying so", async () => {
    const { cfg, git, guide, commit } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: D1');
    let fits = 0;
    Object.assign(cfg.gate, {
      fit: ({ tree }: { tree: string }) => {
        if (fits++ > 0) return null;
        writeFileSync(join(tree, 'allow.json'), '{}\n');
        execFileSync('git', ['add', '.'], { cwd: tree });
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'raise the cap'], { cwd: tree });
        return 'raised the cap';
      },
    });
    const { said } = await guide('src', '--land');
    expect(said).toContain('fit: raised the cap');
    expect(git('show', 'main:allow.json')).toBe('{}');
  });

  it("takes every batch the plan makes, stacks each on the last one's tip at `--next`, and verifies and lands them all at once", async () => {
    const { cfg, root, git, guide, commit } = guidable();
    cfg.checks = { verify: { command: 'run {files}' } };
    const { runner: fixing } = fixingRunner();
    const runner = {
      ...fixing,
      run: async (job: { to: string; task: string }, opts: { cwd: string }) => {
        if (!/verify/.test(job.task)) return fixing.run(job, opts);
        mkdirSync(job.to, { recursive: true });
        for (const [f, v] of [['exit', '0'], ['verify.exit', '0'], ['verify.log', 'ok\n']]) writeFileSync(join(job.to, f), v);
        return { status: 0 };
      },
    };
    const { r, said } = await guide('src', '--size', '1');
    expect(liveScourOf(cfg, 'src')).toMatchObject({ max: 3, batches: [{ n: 1 }, { n: 2 }, { n: 3 }] });
    expect(said.join('\n')).toMatch(/`--next` for batch 2 \(2 defects in 2 batches left\)/);
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: D1');
    const { r: second } = await guide('src', '--next');
    expect(second.guide).toMatchObject({ n: 2, branch: 'scour1-src-b2', base: git('rev-parse', 'scour1-src-b1'), tree: r.guide.tree });
    commit(second.guide.tree, 'b.ts', 'fix two\n\nDefect: D2');
    await guide('src', '--next');
    await expect(guide('src', '--next')).rejects.toThrow("batch 3 is guided fix 1's last");
    const said2: string[] = [];
    const tip = git('rev-parse', 'scour1-src-b3').slice(0, 10);
    const landed: any = await saturateCommand(cfg, runner, root, ['drive', 'src', '--land'], (l: string) => said2.push(l), { env });
    expect(landed.landing).toMatch(/^main fast-forwarded/);
    expect(landed.areas[0].batches.map((b: any) => b.verdicts.map((v: any) => v.verdict))).toEqual([['fixed'], ['fixed'], ['not fixed']]);
    expect(git('show', 'main:src/a.ts') && git('show', 'main:src/b.ts')).toContain('export const y');
    const mbox = readFileSync(join(r.dir, 'jobs', 'src~b3', `guided-${tip}.mbox`), 'utf8');
    expect(mbox).toContain('fix one');
    expect(mbox).toContain('fix two');
  });

  it('refuses to land a branch with no commits', async () => {
    const { guide } = guidable();
    await guide('src', '--defects', 'D1');
    await expect(guide('src', '--land')).rejects.toThrow('has no commits');
  });

  it('stays open after a landing that could not move main, as after a red one', async () => {
    const { cfg, guide } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    const path = join(r.dir, 'record.json');
    const record = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...record, finished: '2026-12-03T22:00:00Z', landing: 'not fast-forwarded: hint: Diverging branches' }));
    expect(openGuidedRunOf(cfg, 'src')?.dir).toBe(r.dir);
    expect(r.dir).toEqual(expect.any(String));
    writeFileSync(path, JSON.stringify({ ...record, finished: '2026-12-03T22:00:00Z', landing: 'main fast-forwarded to abc' }));
    expect(openGuidedRunOf(cfg, 'src')).toBeNull();
  });

  it("stacks on the area's newest unlanded fix branch, as scour fix does, but not on a dropped run's", async () => {
    const { cfg, git, guide, commit } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    commit(r.guide.tree, 'a.ts', 'fix one\n\nDefect: D1');
    Object.assign(cfg.gate, { command: ['false'] });
    await guide('src', '--land');
    // Left unlanded and no longer open, as a run stopped mid-landing is.
    const path = join(r.dir, 'record.json');
    const red = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...red, guided: false }));
    const { r: next, said } = await guide('src', '--defects', 'D2');
    expect(next.guide.base).toBe(git('rev-parse', 'scour1-src-b1'));
    expect(next.record.on).toBe('scour1-src-b1');
    expect(said.some((l: string) => l.includes('(on scour1-src-b1)'))).toBe(true);
    await saturateCommand(cfg, fixingRunner().runner, next.guide.root, ['halt', 'src'], () => {}, { env });
    writeFileSync(path, JSON.stringify({ ...red, guided: false, dropped: true }));
    const { r: third } = await guide('src', '--defects', 'D3');
    expect(third.guide.base).toBe(git('rev-parse', 'main'));
  });

  it('is dropped by scour halt, its branch kept', async () => {
    const { cfg, root, git, guide } = guidable();
    const { r } = await guide('src', '--defects', 'D1');
    await saturateCommand(cfg, fixingRunner().runner, root, ['halt', 'src'], () => {}, { env });
    const record = JSON.parse(readFileSync(join(r.dir, 'record.json'), 'utf8'));
    expect(record).toMatchObject({ dropped: true });
    expect(openGuidedRunOf(cfg, 'src')).toBeNull();
    expect(liveScourOf(cfg, 'src')).toBeNull();
    expect(git('branch', '--list', 'scour1-src-b1')).toContain('scour1-src-b1');
  });
});

describe('reading a guided branch', () => {
  it('takes either trailer form, for its own area only', () => {
    const ids = ['D1', 'D2', 'D3'];
    expect(guidedDefectsOf('x\n\nDefect: D1, D2', 'a', ids)).toEqual(['D1', 'D2']);
    expect(guidedDefectsOf('x\n\nDefect: a D3\nDefect: b D2', 'a', ids)).toEqual(['D3']);
    // A hand fix may name the area by an id it had before a rename.
    expect(guidedDefectsOf('x\n\nDefect: stroke_2 D3', 'stroke.outline', ids, ['stroke_2'])).toEqual(['D3']);
    expect(guidedDefectsOf('x\n\nDefect: stroke_2 D3', 'stroke.outline', ids)).toEqual([]);
    expect(aliasesOf({ area: 'stroke_2', name: 'stroke.outline' })).toEqual(['stroke.outline']);
    expect(guidedDefectsOf('x\n\nDefect: D9', 'a', ids)).toEqual([]);
  });

  it('counts defects committed so far as a fixer log would', () => {
    expect(commitLinesOf(['one\n\nDefect: D2', 'lint', 'two\n\nDefect: D1, D2'], 'a', ['D1', 'D2', 'D3']))
      .toEqual(['skulkr: commit 1/3 for D2', 'skulkr: commit 2/3 for D1 D2']);
  });
});
