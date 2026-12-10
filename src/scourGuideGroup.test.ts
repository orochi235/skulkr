import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveScourOf } from './delveLive.mjs';
import { writeLedger } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { openGuidedRunOf } from './scourGuide.mjs';
import { fixRecordDirOf } from './scourPaths.mjs';
import { guidedVerdictsOf } from './scourGuideBatch.mjs';
import { guidedCommitsOf } from './scourGuideLog.mjs';
import { fixQueueOf, writeFixQueue } from './scourFixQueue.mjs';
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

/** A project with two ledgers, `src` and `lib`, each holding D1 and D2, a passing gate, and a verify that counts its runs. */
const groupable = () => {
  const p = project(['src', 'lib']);
  Object.assign(p.cfg.gate, { command: ['true'], cwd: 'root' });
  p.cfg.git.push = false;
  p.cfg.checks = { verify: { command: 'run {files}' } };
  for (const area of ['src', 'lib']) {
    const defect = (k: number) => ({ id: `D${k}`, claim: `${area} claim ${k}`, where: `src/${area}.ts:${k}`, sightings: [1] });
    writeLedger(p.cfg, { area, commit: p.git('rev-parse', 'main'), files: [`src/${area}.ts`], occasions: Array.from({ length: 10 }, () => ({})), defects: [1, 2].map(defect) });
  }
  const verified: string[] = [];
  const { runner: fixing } = fixingRunner();
  const runner = {
    ...fixing,
    run: async (job: { to: string; task: string }, opts: { cwd: string }) => {
      if (!/verify/.test(job.task)) return fixing.run(job, opts);
      verified.push(job.task);
      mkdirSync(job.to, { recursive: true });
      for (const [f, v] of [['exit', '0'], ['verify.exit', '0'], ['verify.log', 'ok\n']]) writeFileSync(join(job.to, f), v);
      return { status: 0 };
    },
  };
  const guide = (...argv: string[]) => {
    const said: string[] = [];
    return saturateCommand(p.cfg, runner, p.root, ['drive', ...argv], (l: string) => said.push(l), { env }).then((r: any) => ({ r, said }));
  };
  const commit = (tree: string, file: string, message: string) => {
    writeFileSync(join(tree, 'src', file), `export const y = ${Math.random()};\n`);
    execFileSync('git', ['add', '.'], { cwd: tree });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message], { cwd: tree });
  };
  const record = (run: number) => JSON.parse(readFileSync(join(p.cfg.state, 'scour', `fix-${run}`, 'record.json'), 'utf8'));
  return { ...p, guide, commit, record, verified };
};

describe('skulkr scour drive <area> <area>…', () => {
  it('takes its areas off the fix queue as it opens, as a fix run does, so none lingers there once it lands', async () => {
    const { cfg, guide } = groupable();
    writeFixQueue(cfg, ['src', 'other', 'lib']);
    await guide('src', 'lib');
    expect(fixQueueOf(cfg)).toEqual(['other']);
  });

  it('opens one run per area on one shared branch and worktree, each area held and its defects file saying the trailer rule', async () => {
    const { cfg, git, guide } = groupable();
    const { r, said } = await guide('src', 'lib');
    const main = git('rev-parse', 'main').slice(0, 10);
    expect(said).toEqual(expect.arrayContaining([
      'guided group fix 1, 2 on src, lib',
      `branch: scour1-group-b1 at ${main}`,
      expect.stringMatching(/^src: guided fix 1, D1 D2; defects: .*fix-1\/jobs\/src~b1\/scour\.md$/),
      expect.stringMatching(/^lib: guided fix 2, D1 D2; defects: .*fix-2\/jobs\/lib~b1\/scour\.md$/),
    ]));
    expect(existsSync(r.guide.tree)).toBe(true);
    const group = [{ run: 1, area: 'src' }, { run: 2, area: 'lib' }];
    for (const [area, run] of [['src', 1], ['lib', 2]] as const) {
      const open = openGuidedRunOf(cfg, area)!;
      expect(open.n).toBe(run);
      expect(open.record).toMatchObject({ guided: true, group });
      expect(open.guide).toMatchObject({ branch: 'scour1-group-b1', tree: r.guide.tree, ids: ['D1', 'D2'] });
      expect(liveScourOf(cfg, area)).toMatchObject({ does: 'fix', guided: true });
      expect(readFileSync(join(open.dir, 'jobs', `${area}~b1`, 'scour.md'), 'utf8')).toMatch(/^# Guided group: src, lib\n\n.*`Defect: <area> D3`/);
    }
    const { said: listed } = await guide('ls');
    expect(listed.find((l) => /\bsrc\b/.test(l))).toMatch(/fixing.*with lib$/);
    await expect(guide('src', '--defects', 'D1')).rejects.toThrow('has guided fix 1 open');
  });

  it('credits a commit only to the area its `Defect: <area> D<n>` line names, never a bare `Defect: D<n>`', async () => {
    const { cfg, guide, commit } = groupable();
    const { r } = await guide('src', 'lib');
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    commit(r.guide.tree, 'b.ts', 'fix something\n\nDefect: D2');
    commit(r.guide.tree, 'c.ts', 'fix lib two\n\nDefect: lib D2');
    const verdicts = (area: string) => {
      const { guide: g } = openGuidedRunOf(cfg, area)!;
      return Object.fromEntries(guidedVerdictsOf(g, guidedCommitsOf(g)).map((v: any) => [v.id, v.verdict]));
    };
    expect(verdicts('src')).toEqual({ D1: 'fixed', D2: 'not fixed' });
    expect(verdicts('lib')).toEqual({ D1: 'not fixed', D2: 'fixed' });
  });

  it('lands every area in one batch from any member, the branch verified once at its tip', async () => {
    const { cfg, git, guide, commit, record, verified } = groupable();
    const { r } = await guide('src', 'lib');
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    commit(r.guide.tree, 'b.ts', 'fix lib two\n\nDefect: lib D2');
    const { said } = await guide('lib', '--land');
    expect(verified).toHaveLength(1);
    expect(said.filter((l) => /^train: /.test(l))).toEqual([]);
    for (const [run, area, fixed] of [[1, 'src', 'D1'], [2, 'lib', 'D2']] as const) {
      const rec = record(run);
      expect(rec.landing).toMatch(/main fast-forwarded/);
      expect(rec.finished).toBeTruthy();
      expect(rec.batches[0].verify).toMatchObject({ ok: true });
      expect(rec.batches[0].verdicts.filter((v: any) => v.verdict === 'fixed').map((v: any) => v.id)).toEqual([fixed]);
      expect(openGuidedRunOf(cfg, area)).toBeNull();
      expect(liveScourOf(cfg, area)).toBeNull();
      expect(git('show', `main:${fixRecordDirOf(cfg, run)}/record.json`)).toContain('"guided": true');
    }
    expect(git('show', 'main:src/a.ts')).toContain('export const y');
    expect(git('show', 'main:src/b.ts')).toContain('export const y');
    expect(existsSync(r.guide.tree)).toBe(false);
  });

  it('leaves every member open when the landing goes red, taken back up whole by any member and landed again', async () => {
    const { cfg, guide, commit, record } = groupable();
    const { r } = await guide('src', 'lib');
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    Object.assign(cfg.gate, { command: ['false'] });
    await guide('src', '--land');
    expect([record(1).landing, record(2).landing]).toEqual([expect.stringMatching(/^left out: /), expect.stringMatching(/^left out: /)]);
    expect(openGuidedRunOf(cfg, 'src')).not.toBeNull();
    expect(openGuidedRunOf(cfg, 'lib')).not.toBeNull();
    const { said } = await guide('lib');
    expect(said[0]).toBe('guided group fix 1, 2 on src, lib');
    expect(existsSync(r.guide.tree)).toBe(true);
    expect(liveScourOf(cfg, 'src')).toMatchObject({ guided: true });
    Object.assign(cfg.gate, { command: ['true'] });
    await guide('lib', '--land');
    expect([record(1).landing, record(2).landing]).toEqual([expect.stringMatching(/main fast-forwarded/), expect.stringMatching(/main fast-forwarded/)]);
    expect([openGuidedRunOf(cfg, 'src'), openGuidedRunOf(cfg, 'lib')]).toEqual([null, null]);
  });

  it('refuses an area with an unlanded fix branch, a --defects or --batch, and is dropped whole by scour halt on one member', async () => {
    const { cfg, root, git, guide, record } = groupable();
    await expect(guide('src', 'lib', '--defects', 'D1')).rejects.toThrow('--defects and --batch take one area');
    const { r } = await guide('src', 'lib');
    const said: string[] = [];
    await saturateCommand(cfg, fixingRunner().runner, root, ['halt', 'lib', 'src'], (l: string) => said.push(l), { env });
    expect([record(1).dropped, record(2).dropped]).toEqual([true, true]);
    expect(said.filter((l) => /dropped with its group/.test(l))).toHaveLength(2);
    expect(existsSync(r.guide.tree)).toBe(false);
    expect(git('rev-parse', '--verify', 'scour1-group-b1')).toBeTruthy();

    // An area with an unlanded fix branch cannot join a shared branch.
    git('branch', 'scour9-src-b1', 'main');
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'fix\n\nDefect: D1'], { cwd: root });
    git('branch', '-f', 'scour9-src-b1', 'main');
    git('reset', '-q', '--hard', 'HEAD~1');
    mkdirSync(join(cfg.state, 'scour', 'fix-9'), { recursive: true });
    writeFileSync(join(cfg.state, 'scour', 'fix-9', 'record.json'), JSON.stringify({ run: 9, area: 'src', started: new Date().toISOString(), batches: [{ n: 1, branch: 'scour9-src-b1', verdicts: [], defects: [] }] }));
    await expect(guide('src', 'lib')).rejects.toThrow('src has an unlanded fix branch, scour9-src-b1');
  });
});
