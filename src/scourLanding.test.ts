import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaOfBranch, combiningIn, conflictRepairIn, landingOfLog } from './scourLanding.mjs';

const at = (k: number) => `2026-11-29T10:${String(k).padStart(2, '0')}:00.000Z`;
const log = (...texts: string[]) => texts.map((t, k) => `${at(k)} ${t}`);

describe('the landing a fix run leads', () => {
  it('is none until the run reaches its landing', () => {
    expect(landingOfLog(log('scour fix 47 on a at f5f5, `main`\'s tip: 2 batches', 'batch 1: 3 defects (D1 D2 D3) over 1 files, on `main`\'s tip'))).toBeNull();
  });

  it('reads its lanes, batch and newest step from its land, record, preflight and gate lines', () => {
    const landing = landingOfLog(log(
      'scour fix 47 on a at f5f5: 1 batches',
      'batch 1: 1 fixed; 1 commits on scour47-a-b1; verify passed; $0.56',
      'land: scour47-a-b1, 22 commits from fix runs 47, onto main',
      'land: scour46-b.c-b2, 3 commits from fix runs 45, 46, onto main',
      'record: .skulkr/scour/fix-47/, .skulkr/defects/ committed on batch/2026-11-29-scour47 at db17638c58',
      'preflight: passed on db17638c58',
    ));
    expect(landing).toEqual({
      stage: 'gate', line: 'preflight: passed on db17638c58', since: at(2), batch: 'batch/2026-11-29-scour47',
      lanes: [{ branch: 'scour47-a-b1', commits: 22 }, { branch: 'scour46-b.c-b2', commits: 3 }],
    });
  });

  it('is merging once its gate passes, and while it waits on the main checkout; back at the gate on a failure', () => {
    const lines = ['scour fix 47 on a at f5f5: 1 batches', 'land: scour47-a-b1, 22 commits from fix runs 47, onto main', 'preflight: skipped on a first gate'];
    expect(landingOfLog(log(...lines, 'gate: test:batch passed'))?.stage).toBe('merging');
    expect(landingOfLog(log(...lines, 'gate: test:batch passed', 'land: waiting: the main checkout has uncommitted changes'))?.stage).toBe('merging');
    expect(landingOfLog(log(...lines, 'gate: every failure left (2) fails on main\'s tip too; landing over them'))?.stage).toBe('merging');
    expect(landingOfLog(log(...lines, 'gate: test:batch failed (1); its log is x.log'))?.stage).toBe('gate');
  });

  it('waits on its train before its lanes are merged', () => {
    expect(landingOfLog(log('scour fix 3 on a: 1 batches', 'train: waiting up to 180s for b, verifying its last batch'))?.stage).toBe('boarding');
  });

  it('is none while it rides another run\'s train, and its own once it lands alone', () => {
    const rides = log('scour fix 3 on a: 1 batches', 'train: scour3-a-b1 joins b\'s landing (pid 9)');
    expect(landingOfLog(rides)).toBeNull();
    expect(landingOfLog([...rides, `${at(5)} train: not landed with b (red); landing alone`, `${at(6)} land: scour3-a-b1, 2 commits from fix runs 3, onto main`])?.lanes)
      .toEqual([{ branch: 'scour3-a-b1', commits: 2 }]);
  });

  it('names a fix branch\'s area', () => {
    expect(areaOfBranch('scour72-apps.chart.src.pipeline-b1')).toBe('apps.chart.src.pipeline');
    expect(areaOfBranch('main')).toBeNull();
  });
});

describe('the conflict repair a combining landing waits on', () => {
  const jobsWith = (text: string) => {
    const jobs = mkdtempSync(join(tmpdir(), 'skulkr-conflict-'));
    mkdirSync(join(jobs, 'a.b-b1'));
    writeFileSync(join(jobs, 'a.b-b1', 'repair-conflict-faedab448e.log'), text);
    return jobs;
  };
  const combining = { stage: 'combining' as const, line: 'land: scour9-a.b-b1, 2 commits from fix runs 9, onto main', since: '2000-01-01T00:00:00Z' };

  it("names the area and whether its repair is still repairing or verifying, until the landing's line reports it done", () => {
    const repairing = jobsWith('');
    const verifying = jobsWith("skulkr: verifying the fixer's commits\n");
    try {
      expect(conflictRepairIn(repairing, combining)).toEqual({ area: 'a.b', phase: 'repairing' });
      expect(conflictRepairIn(verifying, combining)).toEqual({ area: 'a.b', phase: 'verifying' });
      expect(conflictRepairIn(verifying, { ...combining, line: 'batch: scour9-a.b-b1 merged after a conflict repair of x.ts' })).toBeNull();
      expect(conflictRepairIn(verifying, { ...combining, stage: 'preflight' })).toBeNull();
      expect(conflictRepairIn(verifying, { ...combining, since: '2999-01-01T00:00:00Z' })).toBeNull();
    } finally {
      rmSync(repairing, { recursive: true });
      rmSync(verifying, { recursive: true });
    }
  });
});

describe('the landings combining', () => {
  it('names each other live fix run whose landing is combining, and none once it has the merge lock', () => {
    const state = mkdtempSync(join(tmpdir(), 'skulkr-combining-'));
    try {
      const cfg = { state, saturate: {} };
      const runOn = (area: string, ...texts: string[]) => {
        const dir = join(state, 'scour', area);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), saturate: area, does: 'fix', max: 1, jobs: `fix-${area}` }));
        writeFileSync(join(dir, 'scour.log'), `${log(...texts).join('\n')}\n`);
      };
      runOn('a', 'scour fix 1 on a at f5f5: 1 batches', 'train: waiting up to 180s for b');
      runOn('b', 'scour fix 2 on b at f5f5: 1 batches', 'land: scour2-b-b1, 2 commits from fix runs 2, onto main');
      runOn('c', 'scour fix 3 on c at f5f5: 1 batches', 'land: scour3-c-b1, 1 commits from fix runs 3, onto main', 'record: .skulkr/scour/c/ committed on batch/x at abc');
      expect(combiningIn(cfg, 'a')).toEqual(['b']);
      expect(combiningIn(cfg, 'b')).toEqual([]);
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  });
});
