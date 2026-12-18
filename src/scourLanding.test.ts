import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaOfBranch, combiningIn, landingOfLog, landingsIn, markLandings, repairsIn } from './scourLanding.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { project } from './scourTestKit.ts';

const at = (k: number) => `2026-11-29T10:${String(k).padStart(2, '0')}:00.000Z`;
const log = (...texts: string[]) => texts.map((t, k) => `${at(k)} ${t}`);

describe('the landing a fix run leads', () => {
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
      line: 'preflight: passed on db17638c58', at: at(5), batch:'batch/2026-11-29-scour47',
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

  it('reads its lanes, marks and batch from its newest try, once a red landing repaired its branch and lands again', () => {
    const red = log('scour fix 300 on a at f5f5: landing only',
      'land: scour300-group-b1, 7 commits from fix runs 300, onto main, for a', 'land: scour300-group-b1, 7 commits from fix runs 300, onto main, for b',
      'record: .skulkr/defects/ committed on batch/2026-12-18-scour300 at 4dc287e38d',
      'repair scour300-group-b1 capstone: left out, not repairable this round',
      'land: red: batch/2026-12-18-scour300 and its branches kept', "reland 1: repairing scour300-group-b1 for its last gate's 1 failures");
    expect(landingOfLog(red)?.lanes.map((l: { area?: string }) => l.area)).toEqual(['a', 'b']);
    const again = [...red, `${at(7)} reland 1: landing scour300-group-b1 again`];
    expect(landingOfLog(again)).toMatchObject({ lanes: [], batch: null });
    const landing = landingOfLog([...again, `${at(8)} land: scour300-group-b1, 2 commits from fix runs 300, onto main, for a`,
      `${at(9)} land: scour300-group-b1, 2 commits from fix runs 300, onto main, for b`]);
    expect(landing?.lanes).toEqual(['a', 'b'].map((area) => ({ branch: 'scour300-group-b1', run: 300, commits: 2, out: null, area })));
    expect(landing?.steps).toHaveLength(8);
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

  it('names a capstone repair and its newest line while the landing repairs', () => {
    const jobs = jobsWith('repair-capstone.log', verifyingLog);
    try {
      expect(repairsIn(jobs, repairing)).toEqual([{ kind: 'capstone', area: 'a.b', phase: 'verifying', now: 'on the fleet as weasel-verify-74c03cece7' }]);
      expect(repairsIn(jobs, { ...repairing, line: 'repair a.b-b1 capstone on local: 1 commits, 8.9 min; verify passed' })).toHaveLength(1);
      expect(repairsIn(jobs, { ...repairing, stage: 'preflight' })).toEqual([]);
      expect(repairsIn(jobs, combining)).toEqual([]);
      expect(repairsIn(jobs, repairing, { 'a.b': 'a.renamed' })[0]?.area).toBe('a.renamed');
    } finally {
      rmSync(jobs, { recursive: true });
    }
  });

  it("names a red landing's reland repair alone, not the capstone repairs that ended before it", () => {
    const jobs = jobsWith('repair-capstone.log', verifyingLog);
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(jobs, 'a.b-b1', 'repair-capstone.log'), old, old);
    mkdirSync(join(jobs, 'a.b~reland-1'));
    writeFileSync(join(jobs, 'a.b~reland-1', 'repair-reland-1.log'), 'skulkr: on the fleet as weasel-repair-1\n');
    try {
      expect(repairsIn(jobs, repairing)).toEqual([{ kind: 'reland', area: 'a.b', phase: 'repairing', now: 'on the fleet as weasel-repair-1' }]);
      // A capstone cycle of the landing again, after the reland, names its own repairs and not the reland's.
      mkdirSync(join(jobs, 'c-b1'));
      writeFileSync(join(jobs, 'c-b1', 'repair-capstone.log'), '');
      const later = new Date(Date.now() + 60_000);
      utimesSync(join(jobs, 'c-b1', 'repair-capstone.log'), later, later);
      expect(repairsIn(jobs, repairing).map((r: { kind: string; area: string }) => [r.kind, r.area])).toEqual([['capstone', 'c']]);
    } finally {
      rmSync(jobs, { recursive: true });
    }
  });
});

/** A state directory where each `run(area, n, record, lines)` is a live fix run `n` on `area` with that record and log. */
const stateWithRuns = () => {
  const { cfg } = project();
  const run = (area: string, n: number, record: object | null, lines: string[] = [], pid = process.pid) => {
    const dir = join(cfg.state, 'scour', area);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'lock'), JSON.stringify({ pid, at: new Date().toISOString(), saturate: area, does: 'fix', max: 1, jobs: `fix-${n}` }));
    writeFileSync(join(dir, 'scour.log'), `${log(...lines).join('\n')}\n`);
    mkdirSync(join(cfg.state, 'scour', `fix-${n}`), { recursive: true });
    if (record) writeFileSync(join(cfg.state, 'scour', `fix-${n}`, 'record.json'), JSON.stringify({ run: n, areas: [{ area, batches: [] }], ...record }));
    return { id: area, area, running: { does: 'fix', pid, run: n, since: at(0) } };
  };
  return { cfg, run };
};

describe('the landings combining', () => {
  it('names each other live fix run whose record says it is combining', () => {
    const { cfg, run } = stateWithRuns();
    run('a', 1, { stage: 'boarding' });
    run('b', 2, { stage: 'combining' }, ['land: scour2-b-b1, 2 commits from fix runs 2, onto main']);
    run('c', 3, { stage: 'preflight' }, ['land: scour3-c-b1, 1 commits from fix runs 3, onto main']);
    expect(combiningIn(cfg, 'a')).toEqual(['b']);
    expect(combiningIn(cfg, 'b')).toEqual([]);
  });
});

describe('the landings live fix runs lead', () => {
  it("a landing's stage follows its record", () => {
    const { cfg, run } = stateWithRuns();
    const list = [run('a', 1, { stage: 'repairing', landingSince: at(1) }, ['scour fix 1 on a at f5f5: 1 batches', 'land: scour1-a-b1, 2 commits from fix runs 1, onto main, for a', 'gate: test:batch passed'])];
    expect(landingsIn(cfg, list)).toMatchObject([{ stage: 'repairing', since: at(1), run: 1, area: 'a', line: 'gate: test:batch passed', lanes: [{ branch: 'scour1-a-b1', area: 'a' }] }]);
  });

  it('a run that landed or ended is not listed as landing', () => {
    const { cfg, run } = stateWithRuns();
    const lines = ['scour fix 1 on a at f5f5: 1 batches', 'land: scour1-a-b1, 2 commits from fix runs 1, onto main, for a'];
    for (const stage of ['fixing', 'landed', 'ended']) expect(landingsIn(cfg, [run('a', 1, { stage }, lines)])).toEqual([]);
    expect(landingsIn(cfg, [run('a', 1, {}, lines)])).toEqual([]);
    // One whose process died mid-landing reads as ended once its lease is dead.
    run('a', 1, { stage: 'gate', landingSince: at(1) }, lines);
    expect(fixRunsIn(cfg)[0].stage).toBe('gate');
    rmSync(join(cfg.state, 'scour', 'a', 'lock'));
    expect(fixRunsIn(cfg)[0].stage).toBe('ended');
  });

  it("is one landing for a run's areas, led by its first area's lease, the others its lanes", () => {
    const { cfg, run } = stateWithRuns();
    const record = { stage: 'boarding', landingSince: at(1), areas: [{ area: 'a', batches: [] }, { area: 'b', batches: [] }] };
    const list = [run('b', 7, record), run('a', 7, record), run('x', 8, { stage: 'gate', landingSince: at(2) })];
    const out = landingsIn(cfg, list);
    expect(out.map((l: { area: string; run: number }) => [l.area, l.run])).toEqual([['x', 8], ['a', 7]]);
    expect(out[1].lanes.map((x: { area: string; run?: number; commits: number | null }) => [x.area, x.run, x.commits])).toEqual([['b', 7, null]]);
  });

  it("leaves out a run riding another's train", () => {
    const { cfg, run } = stateWithRuns();
    const list = [run('a', 1, { stage: 'boarding', landingSince: at(1) }), run('b', 2, { stage: 'boarding', landingSince: at(2) }, [], process.ppid)];
    writeFileSync(join(cfg.state, 'scour', 'landing-train.json'), JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), open: true, leader: { area: 'b', branch: 'scour2-b-b1' }, riders: [{ area: 'a', branch: 'scour1-a-b1', pid: process.pid }], results: {} }));
    expect(landingsIn(cfg, list).map((l: { area: string }) => l.area)).toEqual(['b']);
  });

  it("lists a train leader's own group whole, ahead of its riders", () => {
    const { cfg, run } = stateWithRuns();
    const record = { stage: 'boarding', landingSince: at(1), areas: [{ area: 'a', batches: [] }, { area: 'b', batches: [] }] };
    const list = [run('a', 7, record), run('b', 7, record)];
    writeFileSync(join(cfg.state, 'scour', 'landing-train.json'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), open: true, leader: { area: 'a', branch: 'scour7-group-b1' }, riders: [{ area: 'c', branch: 'scour8-c-b1', pid: process.ppid }], results: {} }));
    expect(landingsIn(cfg, list)[0].lanes.map((x: { area: string; branch: string }) => [x.area, x.branch])).toEqual([['a', 'scour7-group-b1'], ['b', 'scour7-group-b1'], ['c', 'scour8-c-b1']]);
  });
});

describe('marking landings on the list', () => {
  it("marks every area its run holds, by run rather than process, and none of another run's", () => {
    const runs = [{ n: 10, dir: '', jobs: '', record: {}, areas: [{ area: 'a', run: 10 }, { area: 'b', run: 11 }] }, { n: 12, dir: '', jobs: '', record: { area: 'c' } }];
    const list = [{ area: 'a', running: { run: 10, pid: 1 } }, { area: 'b', running: { run: 11, pid: 2 } }, { area: 'c', running: { run: 12, pid: 1 } }, { area: 'd', running: null }];
    markLandings(list, [{ run: 10, stage: 'gate', repairs: [] }], runs);
    expect(list.map((l) => (l.running as { landing?: string } | null)?.landing ?? null)).toEqual(['gate', 'gate', null, null]);
  });
});
