import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { holds, landed, landingOf } from './scourCycles.mjs';
import { recordMerged } from './scourLand.mjs';
import { scratch } from './scourTestKit.ts';

const repo = () => {
  const root = scratch();
  const run = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  run('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'a\n');
  run('add', '.');
  run('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a');
  return { root, run };
};

describe('a fix run its batch left out', () => {
  it("records a landing `landed` reads as not landed when main does not hold the run's branch", () => {
    const { root, run } = repo();
    run('checkout', '-qb', 'scour9-x-b1');
    writeFileSync(join(root, 'b.txt'), 'b\n');
    run('add', '.');
    run('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'b');
    const tip = run('rev-parse', 'HEAD');
    run('checkout', '-q', 'main');
    const git = gitIn(root);
    expect(holds(git, 'main', tip)).toBe(false);
    expect(holds(git, 'main', run('rev-parse', 'main'))).toBe(true);
    const report = 'main fast-forwarded to abc and pushed to origin; capstone: 1 dropped';
    expect(landed(landingOf(report, true, 'scour9-x-b1'))).toBe(true);
    const out = landingOf(report, false, 'scour9-x-b1');
    expect(out).toMatch(/^left out: scour9-x-b1 is not in main; /);
    expect(landed(out)).toBe(false);
  });

  it('commits no record when the batch merged none of its lanes', () => {
    const { root, run } = repo();
    const head = run('rev-parse', 'HEAD');
    const got = recordMerged({} as never, root, [], []);
    expect(got.tip).toBe(head);
    expect(got.path).toMatch(/left out/);
    expect(run('rev-parse', 'HEAD')).toBe(head);
  });
});
