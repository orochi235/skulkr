import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaOfBranch, combiningIn, landingOfLog, oneLandingPerProcess, repairsIn } from './scourLanding.mjs';

const at = (k: number) => `2026-11-29T10:${String(k).padStart(2, '0')}:00.000Z`;
const log = (...texts: string[]) => texts.map((t, k) => `${at(k)} ${t}`);

describe('the landing a fix run leads', () => {
  it('is none until the run reaches its landing', () => {
    expect(landingOfLog(log('scour fix 47 on a at f5f5, `main`\'s tip: 2 batches', 'batch 1: 3 defects (D1 D2 D3) over 1 files, on `main`\'s tip'))).toBeNull();
  });

  it("shows a guided run verifying its commits before it boards", () => {
    expect(landingOfLog(log(
      'scour fix 229 on a at 5d47, the tip of `scour229-a-b1`: landing only',
      'verify scour229-a-b1: checking the guided commits before the landing',
    ))).toMatchObject({ stage: 'verifying', since: at(1) });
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
    expect(landing).toMatchObject({
      stage: 'gate', line: 'preflight: passed on db17638c58', since: at(2), at: at(5), batch: 'batch/2026-11-29-scour47',
      lanes: [{ branch: 'scour47-a-b1', commits: 22, out: null }, { branch: 'scour46-b.c-b2', commits: 3, out: null }],
    });
    expect(landing?.steps.map((l: { text: string }) => l.text)).toEqual([
      'batch 1: 1 fixed; 1 commits on scour47-a-b1; verify passed; $0.56',
      'land: scour47-a-b1, 22 commits from fix runs 47, onto main',
      'land: scour46-b.c-b2, 3 commits from fix runs 45, 46, onto main',
      'record: .skulkr/scour/fix-47/, .skulkr/defects/ committed on batch/2026-11-29-scour47 at db17638c58',
      'preflight: passed on db17638c58',
    ]);
  });

  it("marks each lane its capstone repaired or left out, by branch or by id (weasel's train 235)", () => {
    const landing = landingOfLog(log(
      'scour fix 235 on k at c4d6: landing only',
      'land: scour235-k-b1, 15 commits from fix runs 235, onto main',
      'land: scour233-stroke_4-b1, 18 commits from fix runs 233, onto main',
      'land: scour232-text_2-b1, 16 commits from fix runs 232, onto main',
      'land: scour236-list-b1, 15 commits from fix runs 236, onto main',
      'gate: test:batch failed (1); its log is x.log',
      'capstone: 3 failures; k-b1 1, stroke_4-b1 1, list-b1 1',
      'repair scour233-stroke_4-b1 capstone: left out, not repairable this round',
      'repair list-b1 capstone on studio: 0 commits, 3.0 min; verify failed: 1 tests',
      'repair k-b1 capstone on local: 1 commits, 8.9 min; verify passed',
      'patch k-b1: 16 commits on scour235-k-b1',
    ));
    expect(landing?.lanes.map((x: { branch: string, out: string | null }) => [x.branch, x.out])).toEqual([
      ['scour235-k-b1', 'repaired'], ['scour233-stroke_4-b1', 'left out'], ['scour232-text_2-b1', null], ['scour236-list-b1', 'left out'],
    ]);
    expect(landing?.steps).toHaveLength(8);
    expect(landing?.at).toBe(at(10));
  });

  it("reads each lane's area where its line names one, as a group's lanes on one branch do", () => {
    const lanes = landingOfLog(log('scour fix 7 on b at f5f5: landing only', 'land: scour7-group-b1, 3 commits from fix runs 7, onto main, for b',
      'land: scour7-group-b1, 3 commits from fix runs 7, onto main, for a'))?.lanes;
    expect(lanes?.map((l: { run: number; area?: string }) => [l.run, l.area])).toEqual([[7, 'b'], [7, 'a']]);
  });

  it('is merging once its gate passes, and while it waits on the main checkout; back at the gate on a failure', () => {
    const lines = ['scour fix 47 on a at f5f5: 1 batches', 'land: scour47-a-b1, 22 commits from fix runs 47, onto main', 'preflight: skipped on a first gate'];
    expect(landingOfLog(log(...lines, 'gate: test:batch passed'))?.stage).toBe('merging');
    expect(landingOfLog(log(...lines, 'gate: test:batch passed', 'land: waiting: the main checkout has uncommitted changes'))?.stage).toBe('merging');
    expect(landingOfLog(log(...lines, 'gate: every failure left (2) fails on main\'s tip too; landing over them'))?.stage).toBe('merging');
    expect(landingOfLog(log(...lines, 'gate: test:batch failed (1); its log is x.log'))?.stage).toBe('gate');
    const passed = [...lines, 'gate: test:batch passed', 'batch: main moved; merged it in at 432cf0d9dc, not testing again'];
    expect(landingOfLog(log(...passed))?.stage).toBe('merging');
    expect(landingOfLog(log(...passed, 'land: main fast-forwarded to 432cf0d9dc and pushed to origin'))?.stage).toBe('merging');
  });

  it('waits on its train before its lanes are merged', () => {
    expect(landingOfLog(log('scour fix 3 on a: 1 batches', 'train: waiting up to 180s for b, verifying its last batch'))?.stage).toBe('boarding');
  });

  it('is none while it rides another run\'s train, and its own once it lands alone', () => {
    const rides = log('scour fix 3 on a: 1 batches', 'train: scour3-a-b1 joins b\'s landing (pid 9)');
    expect(landingOfLog(rides)).toBeNull();
    expect(landingOfLog([...rides, `${at(5)} train: not landed with b (red); landing alone`, `${at(6)} land: scour3-a-b1, 2 commits from fix runs 3, onto main`])?.lanes)
      .toEqual([{ branch: 'scour3-a-b1', run: 3, commits: 2, out: null }]);
  });

  it('names a fix branch\'s area', () => {
    expect(areaOfBranch('scour72-apps.chart.src.pipeline-b1')).toBe('apps.chart.src.pipeline');
    expect(areaOfBranch('main')).toBeNull();
  });

  it("reads a branch made before a rename as its area's id now", () => {
    expect(areaOfBranch('scour231-text_3-b1', { text_3: 'text.runs' })).toBe('text.runs');
    expect(areaOfBranch('scour231-text_2-b1', { text_3: 'text.runs' })).toBe('text_2');
  });
});

describe('the repairs a landing waits on', () => {
  const jobsWith = (file: string, text: string) => {
    const jobs = mkdtempSync(join(tmpdir(), 'skulkr-repair-'));
    mkdirSync(join(jobs, 'a.b-b1'));
    writeFileSync(join(jobs, 'a.b-b1', file), text);
    return jobs;
  };
  const combining = { stage: 'combining' as const, line: 'land: scour9-a.b-b1, 2 commits from fix runs 9, onto main', since: '2000-01-01T00:00:00Z' };
  const repairing = { stage: 'repairing' as const, line: 'capstone: 6 failures; a.b-b1 5; 1 unattributed', since: '2000-01-01T00:00:00Z' };
  const verifyingLog = "skulkr: verifying the fixer's commits\nskulkr: on the fleet as weasel-verify-74c03cece7\n";

  it("names a conflict repair's area and step, until the landing's line reports it done", () => {
    const started = jobsWith('repair-conflict-faedab448e.log', '');
    const verifying = jobsWith('repair-conflict-faedab448e.log', verifyingLog);
    try {
      expect(repairsIn(started, combining)).toEqual([{ kind: 'conflict', area: 'a.b', phase: 'repairing', now: null }]);
      expect(repairsIn(verifying, combining)).toEqual([{ kind: 'conflict', area: 'a.b', phase: 'verifying', now: 'on the fleet as weasel-verify-74c03cece7' }]);
      expect(repairsIn(verifying, { ...combining, line: 'batch: scour9-a.b-b1 merged after a conflict repair of x.ts' })).toEqual([]);
      expect(repairsIn(verifying, { ...combining, stage: 'preflight' })).toEqual([]);
      expect(repairsIn(verifying, { ...combining, since: '2999-01-01T00:00:00Z' })).toEqual([]);
    } finally {
      rmSync(started, { recursive: true });
      rmSync(verifying, { recursive: true });
    }
  });

  it('names a capstone repair and its newest line from the gate\'s failures until the batch is rebuilt', () => {
    const jobs = jobsWith('repair-capstone.log', verifyingLog);
    try {
      expect(repairsIn(jobs, repairing)).toEqual([{ kind: 'capstone', area: 'a.b', phase: 'verifying', now: 'on the fleet as weasel-verify-74c03cece7' }]);
      expect(repairsIn(jobs, { ...repairing, line: 'capstone: rebuilt batch/x with 1 repaired and 0 left out; testing again' })).toEqual([]);
      expect(repairsIn(jobs, combining)).toEqual([]);
      expect(repairsIn(jobs, repairing, { 'a.b': 'a.renamed' })[0]?.area).toBe('a.renamed');
    } finally {
      rmSync(jobs, { recursive: true });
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

describe('a guided group landing', () => {
  it('is one landing, led by its lowest run, its other members its lanes', () => {
    const g = (area: string, run: number) => ({ area, run, pid: 7, stage: 'boarding', line: '', since: at(1), batch: null, lanes: [{ branch: 'scour448-group-b1', commits: null, area: null }] });
    const out = oneLandingPerProcess([g('b', 449), g('a', 448), { ...g('x', 500), pid: 8 }]);
    expect(out.map((l: { area: string }) => l.area)).toEqual(['a', 'x']);
    expect(out[0].lanes.map((x: { area: string | null; run?: number }) => [x.area, x.run])).toEqual([[null, undefined], ['b', 449]]);
  });
});
