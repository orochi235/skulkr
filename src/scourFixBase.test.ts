import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { scourFix } from './scourFix.mjs';
import { fixBranchesOf, stackBranchFor } from './scourFixBase.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { fixingRunner, project } from './scourTestKit.ts';

const run = (n: number, area: string, batches: { n: number; branch: string | null; ok?: boolean; tip?: string }[]) => ({
  n, dir: '', jobs: [] as string[], record: { area, batches: batches.map((b) => ({ n: b.n, branch: b.branch, verify: b.ok === undefined ? null : { ok: b.ok, ...(b.tip ? { tip: b.tip } : {}) } })) },
});

describe('stacking scour fix batches', () => {
  it('counts a branch whose verify never ran as unfailed, at any tip', () => {
    const r = { n: 5, dir: '', jobs: [] as string[], record: { area: 'a', batches: [{ n: 1, branch: 'scour5-a-b1', verify: { ok: false, unrun: true, tip: 'abc' } }] } };
    expect(fixBranchesOf('a', [r], (() => 'abc') as never)).toMatchObject([{ branch: 'scour5-a-b1', ok: true }]);
  });

  it('lists an area\'s fix branches newest first, by run and then batch', () => {
    const runs = [run(1, 'a', [{ n: 6, branch: 'scour1-a-b6' }]), run(2, 'a', [{ n: 1, branch: 'scour2-a-b1' }, { n: 2, branch: null }, { n: 3, branch: 'scour2-a-b3', ok: false }]), run(3, 'b', [{ n: 1, branch: 'scour3-b-b1' }])];
    expect(fixBranchesOf('a', runs).map((b: { branch: string }) => b.branch)).toEqual(['scour2-a-b3', 'scour2-a-b1', 'scour1-a-b6']);
  });

  it('stacks on the newest branch that verified, unless it is gone or main holds it', () => {
    const { root, cfg, git } = project();
    git('branch', 'scour1-src-b1');
    git('checkout', '-q', '-b', 'scour2-src-b1');
    writeFileSync(join(root, 'src', 'y.ts'), 'export const y = 1;\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'y');
    git('checkout', '-q', 'main');
    const runs = [run(1, 'src', [{ n: 1, branch: 'scour1-src-b1' }]), run(2, 'src', [{ n: 1, branch: 'scour2-src-b1' }, { n: 2, branch: 'scour2-src-b2', ok: false }])];
    expect(stackBranchFor(cfg, root, 'src', runs)).toBe('scour2-src-b1');
    expect(stackBranchFor(cfg, root, 'src', [runs[0]])).toBeNull();
    expect(stackBranchFor(cfg, root, 'src', [run(3, 'src', [{ n: 1, branch: 'scour3-src-b1' }])])).toBeNull();
  });

  it('takes a branch whose verify failed once its tip has moved past the failed one', () => {
    const { root, cfg, git } = project();
    git('checkout', '-q', '-b', 'scour4-src-b1');
    writeFileSync(join(root, 'src', 'y.ts'), 'export const y = 1;\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'y');
    const failed = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    const at = (tip: string) => [run(4, 'src', [{ n: 1, branch: 'scour4-src-b1', ok: false, tip }])];
    expect(stackBranchFor(cfg, root, 'src', at(failed))).toBeNull();
    expect(stackBranchFor(cfg, root, 'src', at('0'.repeat(40)))).toBe('scour4-src-b1');
  });

  it('fixes each batch on the last one\'s branch, and a later run on the area\'s newest branch', async () => {
    const { root, cfg, git } = project();
    const main = git('rev-parse', 'main');
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    writeLedger(cfg, { area: 'src', commit: main, files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 17 }, (_, k) => defect(k + 1)) });
    const said: string[] = [];
    const first = fixingRunner();
    const record = await scourFix(cfg, first.runner, root, 'src', { ready: true }, (l: string) => said.push(l));
    expect(record.areas[0].batches.map((b: { branch: string }) => b.branch)).toEqual(['scour1-src-b1', 'scour1-src-b2']);
    expect(first.seen).toEqual([main, git('rev-parse', 'scour1-src-b1')]);
    expect(git('rev-parse', 'scour1-src-b2^')).toBe(git('rev-parse', 'scour1-src-b1'));
    expect(said[0]).toContain("`main`'s tip");

    const second = fixingRunner();
    said.length = 0;
    await scourFix(cfg, second.runner, root, 'src', { defects: 'D5', ready: true }, (l: string) => said.push(l));
    expect(fixRunsIn(cfg).length).toBe(2);
    expect(second.seen).toEqual([git('rev-parse', 'scour1-src-b2')]);
    expect(said[0]).toContain("the tip of `scour1-src-b2`, the area's newest fix branch");
  });

  it('runs no fixer when every open defect is design-sized, and says which to ask', async () => {
    const { root, cfg, git } = project();
    writeLedger(cfg, { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: [{}], defects: [{ id: 'D5', claim: 'c', where: 'src/f.ts:1', size: 'design', sightings: [1] }] });
    const said: string[] = [];
    const fixing = fixingRunner();
    const out = await scourFix(cfg, fixing.runner, root, 'src', { ready: true }, (l: string) => said.push(l));
    expect(out.plan.ask.map((d: { id: string }) => d.id)).toEqual(['D5']);
    expect(fixing.seen).toEqual([]);
    expect(fixRunsIn(cfg)).toEqual([]);
    expect(said).toEqual(['src: nothing to fix; 1 design-sized defect to ask (D5), for `skulkr scour rule`']);
  });
});
