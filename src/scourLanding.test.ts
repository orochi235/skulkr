import { describe, expect, it } from 'vitest';
import { areaOfBranch, landingOfLog } from './scourLanding.mjs';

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
      stage: 'preflight', line: 'preflight: passed on db17638c58', since: at(2), batch: 'batch/2026-11-29-scour47',
      lanes: [{ branch: 'scour47-a-b1', commits: 22 }, { branch: 'scour46-b.c-b2', commits: 3 }],
    });
  });

  it('waits on its train before its lanes are merged', () => {
    expect(landingOfLog(log('scour fix 3 on a: 1 batches', 'train: waiting up to 180s for b, verifying its last batch'))?.stage).toBe('waiting');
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
