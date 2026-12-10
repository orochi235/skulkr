import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixRunsUnder, runOfArea, setRunStage, stageOfRun } from './fixRun.mjs';
import { fixStatusesFor } from './scourFixStatus.mjs';

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fixrun-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const put = (n: number, record: object) => {
  mkdirSync(join(dir, `fix-${n}`), { recursive: true });
  writeFileSync(join(dir, `fix-${n}`, 'record.json'), JSON.stringify(record));
};
const verdict = (id: string) => ({ id, verdict: 'fixed', line: `[${id}] fixed abcdef1`, sha: 'abcdef1' });

describe('fix runs', () => {
  it('reads a one-area run as a run with one area', () => {
    put(7, { run: 7, area: 'a.b', commit: 'c0', ledgerCommit: 'l1', size: 3, started: '2026-12-10T00:00:00Z', batches: [{ n: 1, branch: 'scour7-a.b-b1', verdicts: [] }] });
    const [run] = fixRunsUnder(dir);
    expect(run.n).toBe(7);
    expect(run.areas.length).toBe(1);
    expect(run.areas[0]).toMatchObject({ area: 'a.b', ledgerCommit: 'l1', size: 3 });
    expect(run).toMatchObject({ branch: 'scour7-a.b-b1', base: 'c0', stage: 'fixing', guided: false, spot: false });
    expect(run.record.area).toBe('a.b');
  });

  it('folds an old group into its lowest run', () => {
    const group = [{ run: 10, area: 'x' }, { run: 11, area: 'y' }, { run: 12, area: 'z' }];
    put(10, { run: 10, area: 'x', guided: true, group, batches: [{ n: 1, verdicts: [verdict('D1')] }], landing: 'main fast-forwarded to abc' });
    put(11, { run: 11, area: 'y', guided: true, group, batches: [{ n: 1, verdicts: [verdict('D2')] }] });
    put(12, { run: 12, area: 'z', guided: true, group, batches: [{ n: 1, verdicts: [verdict('D3')] }] });
    const runs = fixRunsUnder(dir);
    expect(runs.map((r) => r.n)).toEqual([10]);
    expect(runs[0].areas.map((a) => a.area)).toEqual(['x', 'y', 'z']);
    expect(runOfArea(runs, 'z')?.n).toBe(10);
    expect(runs[0].stage).toBe('landed');
    // A folded member's verdicts still read through the status reader.
    expect(fixStatusesFor({ area: 'z', defects: [] }, runs).D3).toMatchObject({ status: 'fixed', run: 10 });
  });

  it('folds a group listed in descending order into its lowest run, areas in listed order', () => {
    const group = [{ run: 32, area: 'z' }, { run: 31, area: 'y' }, { run: 30, area: 'x' }];
    for (const g of group) put(g.run, { run: g.run, area: g.area, guided: true, group, batches: [] });
    const runs = fixRunsUnder(dir);
    expect(runs.map((r) => r.n)).toEqual([30]);
    expect(runs[0].areas.map((a) => a.area)).toEqual(['z', 'y', 'x']);
  });

  it('reads a new multi-area record as written', () => {
    put(20, {
      run: 20, guided: true, commit: 'c1', started: '2026-12-10T00:00:00Z', stage: 'gate',
      areas: [{ area: 'p', ledgerCommit: 'l1', size: 2, batches: [{ n: 1 }] }, { area: 'q', ledgerCommit: 'l2', size: 5, batches: [], landing: 'main merged x' }],
    });
    const [run] = fixRunsUnder(dir);
    expect(run.areas.map((a) => [a.area, a.size, a.landing])).toEqual([['p', 2, null], ['q', 5, 'main merged x']]);
    expect(run.stage).toBe('gate');
  });

  it('reads a record from before stages that finished without landing as ended', () => {
    put(5, { run: 5, area: 'a', batches: [], finished: '2026-12-01T00:00:00Z', landing: 'red: batch/x kept' });
    expect(fixRunsUnder(dir)[0].stage).toBe('ended');
  });

  it('reads a stacked run a later landing carried as landed over the ended stage it stopped at', () => {
    put(6, { run: 6, area: 'a', batches: [], finished: '2026-12-01T00:00:00Z', stage: 'ended', landing: 'landed with fix-7: main fast-forwarded to abc' });
    expect(fixRunsUnder(dir)[0].stage).toBe('landed');
  });

  it("writes an old group's stage on its lowest member's record, which its folded run reads", () => {
    const state = join(dir, 'state');
    const scour = join(state, 'scour');
    const group = [{ run: 10, area: 'x' }, { run: 11, area: 'y' }];
    for (const g of group) {
      mkdirSync(join(scour, `fix-${g.run}`), { recursive: true });
      writeFileSync(join(scour, `fix-${g.run}`, 'record.json'), JSON.stringify({ run: g.run, area: g.area, guided: true, group, batches: [] }));
    }
    setRunStage({ state }, 11, 'gate');
    expect(fixRunsUnder(scour)[0]).toMatchObject({ n: 10, stage: 'gate' });
    expect(stageOfRun({ state }, 11)).toBe('gate');
    expect(JSON.parse(readFileSync(join(scour, 'fix-11', 'record.json'), 'utf8')).stage).toBeUndefined();
  });
});
