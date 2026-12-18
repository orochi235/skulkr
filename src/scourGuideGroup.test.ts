import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveScourOf } from './delveLive.mjs';
import { leaseAt } from './lease.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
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

/** A project with ledgers `areas` (`src` and `lib`), each holding D1 and D2, a passing gate, and a verify that counts its runs. */
const groupable = (areas = ['src', 'lib']) => {
  const p = project(areas);
  Object.assign(p.cfg.gate, { command: ['true'], cwd: 'root' });
  p.cfg.git.push = false;
  p.cfg.checks = { verify: { command: 'run {files}' } };
  for (const area of areas) {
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

  it('opens one run over every area on one shared branch and worktree, each area held and its defects file saying the trailer rule', async () => {
    const { cfg, git, guide } = groupable();
    const { r, said } = await guide('src', 'lib');
    const main = git('rev-parse', 'main').slice(0, 10);
    expect(said).toEqual(expect.arrayContaining([
      'guided group fix 1 on src, lib',
      `branch: scour1-group-b1 at ${main}`,
      expect.stringMatching(/^src: guided fix 1, D1 D2; defects: .*fix-1\/jobs\/src~b1\/scour\.md$/),
      expect.stringMatching(/^lib: guided fix 1, D1 D2; defects: .*fix-1\/jobs\/lib~b1\/scour\.md$/),
    ]));
    expect(existsSync(r.guide.tree)).toBe(true);
    for (const area of ['src', 'lib']) {
      const open = openGuidedRunOf(cfg, area)!;
      expect(open.n).toBe(1);
      expect(open.record).toMatchObject({ guided: true, areas: [{ area: 'src' }, { area: 'lib' }] });
      expect(open.guide).toMatchObject({ branch: 'scour1-group-b1', tree: r.guide.tree, ids: ['D1', 'D2'] });
      expect(liveScourOf(cfg, area)).toMatchObject({ does: 'fix', guided: true });
      expect(readFileSync(join(open.dir, 'jobs', `${area}~b1`, 'scour.md'), 'utf8')).toMatch(/^# Guided group: src, lib\n\n.*`Defect: <area> D3`[\s\S]*\n## Fix the rule, not the case\n[\s\S]*\n## Before `--land`/);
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

  it("records a member's asked defect as a question, a commit naming it still its fix", async () => {
    const { guide, commit, record } = groupable();
    const { r } = await guide('src', 'lib');
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    await guide('lib', 'ask', 'D1', 'which', 'way?');
    await guide('src', 'ask', 'D1', 'moot');
    await expect(guide('lib', 'ask', 'D9', 'no')).rejects.toThrow("D9 is not in lib's batch");
    await guide('lib', '--land');
    const verdicts = (area: string) => Object.fromEntries(record(1).areas.find((a: any) => a.area === area).batches[0].verdicts.map((v: any) => [v.id, v.line]));
    expect(verdicts('lib')).toMatchObject({ D1: '[D1] (scour): question (which way?)', D2: expect.stringContaining('not fixed') });
    expect(verdicts('src').D1).toMatch(/fixed [0-9a-f]+ \(guided\)/);
  });

  it('lands every area in one batch from any member, the branch verified once at its tip', async () => {
    const { cfg, git, guide, commit, record, verified } = groupable();
    const { r } = await guide('src', 'lib');
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    commit(r.guide.tree, 'b.ts', 'fix lib two\n\nDefect: lib D2');
    const { said } = await guide('lib', '--land');
    expect(verified).toHaveLength(1);
    expect(said.filter((l) => /^train: /.test(l))).toEqual([]);
    const rec = record(1);
    expect(rec.landing).toMatch(/main fast-forwarded/);
    expect(rec.finished).toBeTruthy();
    expect(git('show', `main:${fixRecordDirOf(cfg, 1)}/record.json`)).toContain('"guided": true');
    for (const [area, fixed] of [['src', 'D1'], ['lib', 'D2']] as const) {
      const own = rec.areas.find((a: any) => a.area === area);
      expect(own.batches[0].verify).toMatchObject({ ok: true });
      expect(own.batches[0].verdicts.filter((v: any) => v.verdict === 'fixed').map((v: any) => v.id)).toEqual([fixed]);
      expect(openGuidedRunOf(cfg, area)).toBeNull();
      expect(liveScourOf(cfg, area)).toBeNull();
    }
    expect(git('show', 'main:src/a.ts')).toContain('export const y');
    expect(git('show', 'main:src/b.ts')).toContain('export const y');
    expect(existsSync(r.guide.tree)).toBe(false);
  }, 15_000);

  it('leaves every member open when the landing goes red, taken back up whole by any member and landed again', async () => {
    const { cfg, root, guide, commit, record } = groupable();
    const { r } = await guide('src', 'lib');
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    Object.assign(cfg.gate, { command: ['false'] });
    await guide('src', '--land');
    expect(record(1).landing).toMatch(/^left out: /);
    // A plain fix landing of one area would mark the shared run landed for an area it never released.
    await expect(saturateCommand(cfg, fixingRunner().runner, root, ['fix', 'lib', '--land'], () => {}, { env })).rejects.toThrow("is guided group fix 1's; `skulkr scour drive 1 --land`");
    expect(openGuidedRunOf(cfg, 'src')).not.toBeNull();
    expect(openGuidedRunOf(cfg, 'lib')).not.toBeNull();
    const { said } = await guide('lib');
    expect(said[0]).toBe('guided group fix 1 on src, lib');
    expect(existsSync(r.guide.tree)).toBe(true);
    expect(liveScourOf(cfg, 'src')).toMatchObject({ guided: true });
    Object.assign(cfg.gate, { command: ['true'] });
    await guide('lib', '--land');
    expect(record(1).landing).toMatch(/main fast-forwarded/);
    expect([openGuidedRunOf(cfg, 'src'), openGuidedRunOf(cfg, 'lib')]).toEqual([null, null]);
  }, 15_000);

  it('refuses an area with an unlanded fix branch, a --defects or --batch, and is dropped whole by scour halt on one member', async () => {
    const { cfg, root, git, guide, record } = groupable();
    await expect(guide('src', 'lib', '--defects', 'D1')).rejects.toThrow('--defects and --batch take one area');
    const { r } = await guide('src', 'lib');
    const said: string[] = [];
    await saturateCommand(cfg, fixingRunner().runner, root, ['halt', 'lib', 'src'], (l: string) => said.push(l), { env });
    expect(record(1).dropped).toBe(true);
    expect(existsSync(join(cfg.state, 'scour', 'fix-2'))).toBe(false);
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

/** Run directories under the scour state, by name. */
const runDirsOf = (cfg: any) => readdirSync(join(cfg.state, 'scour')).filter((n) => /^fix-\d+$/.test(n)).sort();

describe('a guided group as one fix run', () => {
  const three = ['src', 'lib', 'app'];

  it('opens a group as one run', async () => {
    const { cfg, guide } = groupable(three);
    await guide(...three);
    expect(runDirsOf(cfg)).toEqual(['fix-1']);
    for (const area of three) expect(leaseAt(join(cfg.state, 'scour', area, 'lock'))).toMatchObject({ jobs: 'fix-1', guided: true });
    expect(JSON.parse(readFileSync(join(cfg.state, 'scour', 'fix-1', 'record.json'), 'utf8')).areas.map((a: any) => a.area)).toEqual(three);
    expect(fixRunsIn(cfg).map((r) => [r.n, r.areas!.map((a) => a.area)])).toEqual([[1, three]]);
  });

  it('lands a group once', async () => {
    const { cfg, git, guide, commit, record } = groupable(three);
    const { r } = await guide(...three);
    commit(r.guide.tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    commit(r.guide.tree, 'b.ts', 'fix app two\n\nDefect: app D2');
    await guide('1', '--land');
    const landed = JSON.parse(git('show', `main:${fixRecordDirOf(cfg, 1)}/record.json`));
    expect(landed.areas.map((a: any) => a.area)).toEqual(three);
    expect(record(1).landing).toMatch(/main fast-forwarded/);
    expect(git('log', '--format=%s', 'main').split('\n').filter((s) => s.startsWith('record scour fix'))).toEqual(['record scour fix 1 on src, lib, app']);
    for (const area of three) {
      expect(git('ls-tree', '-r', '--name-only', 'main', `${cfg.record.dir}/scour/${area}`)).toMatch(/ledger\.json/);
      expect(openGuidedRunOf(cfg, area)).toBeNull();
    }
    expect(runDirsOf(cfg)).toEqual(['fix-1']);
  }, 15_000);

  it('lands an old-shape group under the new code', async () => {
    const { cfg, root, git, guide, commit, record } = groupable(three);
    // A group opened before one run held it: a run, record and defects file per area, each record naming the group.
    const base = git('rev-parse', 'main');
    const tree = join(scratch(), 'guide');
    git('worktree', 'add', '-q', '-b', 'scour1-group-b1', tree, 'main');
    const group = three.map((area, i) => ({ run: i + 1, area }));
    for (const { run, area } of group) {
      const dir = join(cfg.state, 'scour', `fix-${run}`);
      const defects = [{ id: 'D1', files: [`src/${area}.ts`] }, { id: 'D2', files: [`src/${area}.ts`] }];
      mkdirSync(join(dir, 'jobs', `${area}~b1`), { recursive: true });
      writeFileSync(join(dir, 'guided-batches.json'), JSON.stringify([{ n: 1, ids: ['D1', 'D2'], defects }]));
      writeFileSync(join(dir, 'jobs', `${area}~b1`, 'guided.json'), JSON.stringify({ area, aliases: [], n: 1, ids: ['D1', 'D2'], branch: 'scour1-group-b1', base, tree, root, defects, group }));
      writeFileSync(join(dir, 'jobs', `${area}~b1`, 'fix.log'), 'skulkr: guided by a session\n');
      writeFileSync(join(dir, 'record.json'), JSON.stringify({ run, area, commit: base, on: 'main', ledgerCommit: base, size: 2, guided: true, guide: { n: 1 }, started: new Date().toISOString(), batches: [], group }));
    }
    commit(tree, 'a.ts', 'fix src one\n\nDefect: src D1');
    commit(tree, 'c.ts', 'fix app two\n\nDefect: app D2');
    expect(fixRunsIn(cfg).map((r) => [r.n, r.areas!.map((a) => a.area)])).toEqual([[1, three]]);
    const { said: listed } = await guide('ls');
    expect(listed.filter((l) => /fixing|orphaned/.test(l))).toEqual([expect.stringMatching(/^\s+1\s+src\s.*with lib, app$/)]);
    // Taken up, each old member holds its own run, which the Scour page reads as the group's one run.
    await guide('lib');
    for (const area of three) expect(liveScourOf(cfg, area)).toMatchObject({ run: 1, guided: true });
    await guide('lib', '--land');
    for (const [run, fixed] of [[1, ['D1']], [2, []], [3, ['D2']]] as const) {
      const rec = record(run);
      expect(rec.landing).toMatch(/main fast-forwarded/);
      expect(rec.batches[0].verdicts.filter((v: any) => v.verdict === 'fixed').map((v: any) => v.id)).toEqual(fixed);
      expect(git('show', `main:${fixRecordDirOf(cfg, run)}/record.json`)).toContain('"guided": true');
    }
    expect(git('log', '--format=%s', 'main').split('\n').filter((s) => s.startsWith('record scour fix'))).toHaveLength(1);
    for (const area of three) expect(openGuidedRunOf(cfg, area)).toBeNull();
    expect(fixRunsIn(cfg)).toHaveLength(1);
  }, 15_000);

  it('drive ls lists a run once', async () => {
    const { guide } = groupable(three);
    await guide(...three);
    const { said } = await guide('ls');
    const rows = said.filter((l) => /fixing/.test(l));
    expect(rows).toEqual([expect.stringMatching(/^\s+1\s+src\s.*with lib, app$/)]);
  });

  it('takes a run number in place of an area: drive <N> and halt <N>', async () => {
    const { cfg, root, guide, record } = groupable(three);
    await guide(...three);
    const { said } = await guide('1');
    expect(said[0]).toBe('guided group fix 1 on src, lib, app');
    await saturateCommand(cfg, fixingRunner().runner, root, ['halt', '1'], () => {}, { env });
    expect(record(1).dropped).toBe(true);
    for (const area of three) expect(openGuidedRunOf(cfg, area)).toBeNull();
    // A number names only an open run, so it never opens a fresh one on a finished run's area.
    await expect(guide('1')).rejects.toThrow('no fix run 1 is open');
  });
});
