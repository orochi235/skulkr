import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prunableRunsOf, pruneFixRuns } from './scourPrune.mjs';

const DAY = 864e5;
const now = Date.parse('2026-12-14T12:00:00Z');

/** A state directory holding fix run `fix-<n>` for each of `runs`, its record and a job's files. */
const stateWith = (runs: { n: number, record: object }[]) => {
  const state = mkdtempSync(join(tmpdir(), 'prune-'));
  for (const { n, record } of runs) {
    const job = join(state, 'scour', `fix-${n}`, 'jobs', 'a~b1');
    mkdirSync(job, { recursive: true });
    writeFileSync(join(state, 'scour', `fix-${n}`, 'record.json'), JSON.stringify({ run: n, areas: [{ area: 'a', batches: [] }], ...record }));
    writeFileSync(join(job, 'fix.log'), 'x'.repeat(1000));
    writeFileSync(join(job, 'fix.mbox'), 'patch');
    writeFileSync(join(job, 'verify.exit'), '0');
    writeFileSync(join(job, 'claude.json'), '{}');
  }
  return { state, saturate: { pruneDays: 3 } };
};

describe('pruneFixRuns', () => {
  it("deletes a run's logs and patches once main took it pruneDays ago, keeping its records and markers", () => {
    const old = new Date(now - 4 * DAY).toISOString();
    const recent = new Date(now - 1 * DAY).toISOString();
    const cfg = stateWith([
      { n: 1, record: { landing: 'landed abc1234', landedAt: old, finished: old, stage: 'landed' } },
      { n: 2, record: { landing: 'landed abc1235', landedAt: recent, finished: recent, stage: 'landed' } },
      { n: 3, record: { finished: old, stage: 'ended' } },
    ]);
    expect(pruneFixRuns(cfg, { now, dry: true })).toMatchObject({ runs: 1, files: 2 });
    expect(pruneFixRuns(cfg, { now })).toEqual({ runs: 1, files: 2, bytes: 1005 });
    const job = (n: number) => join(cfg.state, 'scour', `fix-${n}`, 'jobs', 'a~b1');
    expect(['fix.log', 'fix.mbox', 'verify.exit', 'claude.json'].map((f) => existsSync(join(job(1), f)))).toEqual([false, false, true, true]);
    // A run landed lately, and one that ended without landing, keep everything.
    expect(existsSync(join(job(2), 'fix.log')) && existsSync(join(job(3), 'fix.mbox'))).toBe(true);
    // Pruned once, a run is not walked again.
    expect(pruneFixRuns(cfg, { now }).runs).toBe(0);
  });

  it('keeps every run whole when pruneDays is null', () => {
    expect(prunableRunsOf([{ stage: 'landed', landedAt: '2026-01-01', dir: '/nowhere' }] as any, now, 3)).toHaveLength(1);
    expect(pruneFixRuns({ state: '/nowhere', saturate: { pruneDays: null } })).toEqual({ runs: 0, files: 0, bytes: 0 });
  });
});
