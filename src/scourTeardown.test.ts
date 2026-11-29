import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { saturateCommand } from './saturate.mjs';
import { pruneJobs } from './scourTeardown.mjs';
import { fakeRunner, project, scratch } from './scourTestKit.ts';

const job = (dir: string, home: boolean) => {
  mkdirSync(dir, { recursive: true });
  if (home) writeFileSync(join(dir, 'exit'), '0\n');
};

describe('scour teardown', () => {
  it('keeps only reviews that came home, and removes what empties', () => {
    const { cfg } = project();
    const jobs = join(cfg.state, 'scour', 'src', 'jobs');
    job(join(jobs, '02-claude', 'review'), true);
    job(join(jobs, '02-claude', 'match1'), true);
    job(join(jobs, '03-claude', 'review'), false);
    writeFileSync(join(jobs, '03-claude', 'review.log'), '');
    pruneJobs(cfg, 'src');
    expect(existsSync(join(jobs, '02-claude', 'review', 'exit'))).toBe(true);
    expect(existsSync(join(jobs, '02-claude', 'match1'))).toBe(false);
    expect(existsSync(join(jobs, '03-claude'))).toBe(false);
    rmJobsReview(jobs);
    pruneJobs(cfg, 'src');
    expect(existsSync(jobs)).toBe(false);
  });

  it('clears a killed delve\'s leftovers as the next delve of the area starts', async () => {
    const { root, cfg } = project();
    job(join(cfg.state, 'scour', 'src', 'jobs', '07-claude', 'match1'), false);
    await saturateCommand(cfg, fakeRunner([['A'], ['B']]), root, ['src', '--max', '2'], () => {});
    expect(existsSync(join(cfg.state, 'scour', 'src', 'jobs'))).toBe(false);
  });

  it('runs its cleanup on SIGTERM, and the signal still ends the process', () => {
    const dir = scratch();
    const mark = join(dir, 'cleaned');
    const mod = new URL('./scourTeardown.mjs', import.meta.url).href;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { writeFileSync } from 'node:fs';
      import { onStopSignal } from ${JSON.stringify(mod)};
      onStopSignal(() => writeFileSync(${JSON.stringify(mark)}, 'yes'));
      setTimeout(() => {}, 10_000);
      process.kill(process.pid, 'SIGTERM');
    `], { timeout: 5_000 });
    expect(child.signal).toBe('SIGTERM');
    expect(readFileSync(mark, 'utf8')).toBe('yes');
  });
});

const rmJobsReview = (jobs: string) => spawnSync('rm', ['-rf', join(jobs, '02-claude')]);
