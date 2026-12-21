import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { trailerDefectsOf } from './progress.mjs';
import { scourFix, scourFixPooled } from './scourFix.mjs';
import { poolFindingsMarkdown, poolVerdictsOf } from './scourFixPool.mjs';
import { project, scratch } from './scourTestKit.ts';

const defect = (area: string, k: number) => ({ id: `D${k}`, claim: `${area} claim ${k}`, where: `${area}/x.ts:${k}`, sightings: [1] });

/** A fixer that commits one fix naming `a D1` and answers each area's D1, recording the defects file it was handed. */
const poolingRunner = () => {
  const handed: string[] = [];
  const runner = {
    unavailableNodes: () => new Set(), jobs: () => [],
    run: async (job: { to: string; task: string }, { cwd }: { cwd: string }) => {
      mkdirSync(job.to, { recursive: true });
      writeFileSync(join(job.to, 'exit'), '0');
      const git = (dir: string, ...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
      handed.push(readFileSync(join(cwd, '.skulkr/in/a~b1/scour.md'), 'utf8'));
      const tree = join(scratch(), 'w');
      git(cwd, 'worktree', 'add', '-q', '--detach', tree, git(cwd, 'rev-parse', 'HEAD'));
      writeFileSync(join(tree, 'a', 'x.ts'), 'export const x = 2;\n');
      git(tree, 'add', '.');
      git(tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'fix a\n\nDefect: a D1');
      writeFileSync(join(job.to, 'fix.mbox'), `${git(tree, 'format-patch', '-1', '--stdout')}\n`);
      git(cwd, 'worktree', 'remove', '--force', tree);
      const result = '[a D1] (scour): fixed\n[b D1] (scour): not a defect (no longer applies), gone\ntally: 1 of 2 fixed';
      writeFileSync(join(job.to, 'claude.json'), JSON.stringify({ type: 'result', is_error: false, result, total_cost_usd: 0.4 }));
      return { status: 0 };
    },
  };
  return { runner, handed };
};

describe('pooled fix runs', () => {
  it('reads a `Defect: <area> D3` trailer as its area\'s, apart from a bare one', () => {
    expect(trailerDefectsOf('fix\n\nDefect: D3, D7\nDefect: svg.part_2 D4')).toEqual(['D3', 'D7', 'svg.part_2 D4']);
  });

  it('heads each defect with its area, and reads each area\'s verdicts from its own lines', () => {
    const parts = [{ area: 'a', defects: [defect('a', 1)] }, { area: 'a.b', defects: [defect('a.b', 1)] }];
    const md = poolFindingsMarkdown(parts, (ds: any[]) => ds.map((d) => `## [${d.id}] ${d.claim}`).join('\n'));
    expect(md).toMatch(/## \[a D1\] a claim 1/);
    expect(md).toMatch(/## \[a\.b D1\] a\.b claim 1/);
    const report = '[a D1] (scour): fixed abc1234\n[a.b D1] (scour): not a defect, gone';
    const verdicts = poolVerdictsOf(report, parts, (vs: any) => vs);
    expect(verdicts.map((v: any[]) => v.map((x) => [x.id, x.verdict]))).toEqual([[['D1', 'fixed']], [['D1', 'not a defect']]]);
  });

  it('fixes several areas in one batch on one branch, each area keeping its own verdicts and share', async () => {
    const { root, cfg, git } = project(['a', 'b']);
    const commit = git('rev-parse', 'main');
    for (const area of ['a', 'b']) writeLedger(cfg, { area, commit, files: [`${area}/x.ts`], occasions: Array.from({ length: 10 }, () => ({})), defects: [defect(area, 1)] });
    const { runner, handed } = poolingRunner();
    const record = await scourFixPooled(cfg, runner, root, ['a', 'b'], { ready: true }, () => {});
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatch(/\[a D1\][\s\S]*\[b D1\]/);
    expect(record).toMatchObject({ pooled: true, ready: 'scour1-group-b1' });
    const [a, b] = record.areas;
    expect(a.batches[0]).toMatchObject({ branch: 'scour1-group-b1', verdicts: [{ id: 'D1', verdict: 'fixed' }] });
    expect(b.batches[0]).toMatchObject({ branch: 'scour1-group-b1', verdicts: [{ id: 'D1', verdict: 'not a defect' }] });
    expect(a.batches[0].costUsd + b.batches[0].costUsd).toBeCloseTo(0.4);
  });

  it('refuses one area named twice, and a flag that takes one area', async () => {
    const { root, cfg } = project(['a', 'b']);
    await expect(scourFixPooled(cfg, poolingRunner().runner, root, ['a', 'a'], {}, () => {})).rejects.toThrow('named twice');
    await expect(scourFixPooled(cfg, poolingRunner().runner, root, ['a', 'b'], { defects: 'D1' }, () => {})).rejects.toThrow('take one area');
  });

  it('lands every area of the run in one landing, and relands a red one through its first area', async () => {
    const { root, cfg, git } = project(['a', 'b']);
    Object.assign(cfg.gate, { command: ['false'], cwd: 'root' });
    cfg.git.push = false;
    cfg.saturate.relands = 0;
    const commit = git('rev-parse', 'main');
    for (const area of ['a', 'b']) writeLedger(cfg, { area, commit, files: [`${area}/x.ts`], occasions: Array.from({ length: 10 }, () => ({})), defects: [defect(area, 1)] });
    const red = await scourFixPooled(cfg, poolingRunner().runner, root, ['a', 'b'], {}, () => {});
    expect(red.landing).not.toMatch(/fast-forwarded/);
    expect(git('rev-parse', 'main')).toBe(commit);
    await expect(scourFix(cfg, poolingRunner().runner, root, 'b', { land: true }, () => {})).resolves.toBeTruthy();
    cfg.gate.command = ['true'];
    const landed = await scourFix(cfg, poolingRunner().runner, root, 'b', { land: true }, () => {});
    expect(landed).toMatchObject({ run: 1, pooled: true });
    expect(landed.landing).toMatch(/^main fast-forwarded/);
    expect(git('show', 'main:a/x.ts')).toContain('x = 2');
    // Both ledgers land with the fix, so the registry closes each area's defects.
    for (const area of ['a', 'b']) expect(git('ls-tree', '-r', '--name-only', 'main', `.skulkr/scour/${area}`)).toContain('ledger.json');
    expect(git('branch', '--list', 'scour1-*')).toBe('');
  }, 20_000);
});
