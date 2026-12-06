import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { landed } from './scourCycles.mjs';
import { noteCarriedLandings } from './scourLand.mjs';
import { scratch } from './scourTestKit.ts';

const runAt = (dir: string, n: number, record: object) => {
  const at = join(dir, `fix-${n}`);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'record.json'), JSON.stringify(record));
  return { n, dir: at, record };
};

describe('noteCarriedLandings', () => {
  it('marks a stopped run another run\'s landing carried as landed, and leaves the rest alone', () => {
    const root = scratch();
    const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(join(root, 'a.txt'), 'a\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a');
    const tip = git('rev-parse', 'HEAD');
    const state = scratch();
    const stopped = runAt(state, 160, { area: 'x', stopped: true, landing: null });
    const done = runAt(state, 150, { area: 'x', landing: 'main fast-forwarded to 0000000000' });
    const other = runAt(state, 170, { area: 'y', landing: null });
    const lanes = [{ fixCommits: [tip], carried: [150, 160, 162] }, { fixCommits: ['f'.repeat(40)], carried: [170] }];
    const report = 'main fast-forwarded to abc and pushed to origin';
    noteCarriedLandings(gitIn(root), 'main', lanes, [stopped, done, other], 162, report);
    const read = (r: { dir: string }) => JSON.parse(readFileSync(join(r.dir, 'record.json'), 'utf8'));
    expect(read(stopped).landing).toBe(`landed with fix-162: ${report}`);
    expect(landed(read(stopped).landing)).toBe(true);
    expect(read(done).landing).toBe('main fast-forwarded to 0000000000');
    expect(read(other).landing).toBeNull();

    noteCarriedLandings(gitIn(root), 'main', lanes, [runAt(state, 180, { landing: null })].map((r) => ({ ...r, n: 160 })), 162, 'red: 2 failures');
    expect(read({ dir: join(state, 'fix-180') }).landing).toBeNull();
  });
});
