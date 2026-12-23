import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defectStatesOf } from './defectState.mjs';
import { writeLedger } from './ledger.mjs';
import { fixWorkOf } from './scourFixQueue.mjs';
import { fixShelfOf, fixStatusesFor, openTestFor, registryFixedIn, registryLinesIn, withRegistryFixes } from './scourFixStatus.mjs';
import { BATCH_MAX, fixPlanFor } from './scourFixPlan.mjs';
import { project } from './scourTestKit.ts';

describe('withRegistryFixes', () => {
  it('shows a defect the registry records fixed as fixed, leaving a fix run\'s own entries alone', () => {
    const shelf = { batches: [], ask: [], lastRun: null, statuses: { D2: { status: 'fixed', run: 3, branch: 'b', verified: true } } };
    const defects = [{ id: 'D1', registry: { status: 'fixed', sha: 'abc' } }, { id: 'D2', registry: { status: 'fixed', sha: 'def' } }, { id: 'D3', registry: { status: 'open' } }];
    const out = withRegistryFixes(shelf, defects);
    expect(out.statuses.D1).toMatchObject({ status: 'fixed', registry: true, sha: 'abc', run: null });
    expect(out.statuses.D2).toBe(shelf.statuses.D2);
    expect(out.statuses.D3).toBeUndefined();
  });
});

describe("a running run's batches", () => {
  it('mark what the run itself sent as fixing, not the default plan\'s batch of the same number', () => {
    const { cfg, git } = project();
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: BATCH_MAX + 2 }, (_, k) => defect(k + 1)) };
    writeLedger(cfg, ledger);
    const runs = [{ n: 1, dir: '/nowhere', jobs: ['src~b2'], record: null }];
    const second = fixPlanFor(ledger).batches[1]!.defects.map((d: { id: string }) => d.id);
    expect(second.length).toBeGreaterThan(1);
    const fixing = (shelf: { statuses: Record<string, { status: string }> } | null) => Object.keys(shelf?.statuses ?? {}).filter((id) => shelf?.statuses[id].status === 'fixing');
    expect(fixing(fixShelfOf(cfg, ledger, runs, {}, new Map(), [{ n: 1, ids: ['D4'] }, { n: 2, ids: ['D7'] }]))).toEqual(['D7']);
    expect(fixing(fixShelfOf(cfg, ledger, runs, {}))).toEqual(second);
  });

  it("show a defect the fixer's report finds nothing to fix in by that verdict while the batch is out", () => {
    const { cfg, git, root } = project();
    const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: [{}], defects: [1, 2].map((k) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] })) };
    writeLedger(cfg, ledger);
    const dir = join(root, 'fix-1');
    mkdirSync(join(dir, 'batches', 'b1'), { recursive: true });
    writeFileSync(join(dir, 'batches', 'b1', 'fix.md'), '[D1] claim 1 (scour): not a defect. The guard already reverts it.\n[D2] claim 2 (scour): fixed abc1234\n');
    const shelf = fixShelfOf(cfg, ledger, [{ n: 1, dir, jobs: ['src~b1'], record: null }], {}, new Map(), [{ n: 1, ids: ['D1', 'D2'] }]);
    expect(shelf?.statuses.D1).toMatchObject({ status: 'not a defect', run: 1, why: 'The guard already reverts it.' });
    expect(shelf?.statuses.D2).toMatchObject({ status: 'fixing', stage: 'analyzing' });
  });

  it("show each pooled area's defects where the shared job has them, the same id apart", () => {
    const { cfg, git, root } = project(['a', 'b']);
    const ledgerFor = (area: string) => ({ area, commit: git('rev-parse', 'main'), files: [`${area}/x.ts`], occasions: [{}], defects: [1, 2].map((k) => ({ id: `D${k}`, claim: `claim ${k}`, where: `${area}/x.ts:${k}`, sightings: [1] })) });
    const dir = join(root, 'fix-1');
    mkdirSync(join(dir, 'jobs', 'a~b1'), { recursive: true });
    writeFileSync(join(dir, 'jobs', 'a~b1', 'fix.log'), 'skulkr: commit 1/4 for b D1: fix it\n');
    const live = [{ n: 1, ids: ['D1', 'D2'], pool: { run: 1, lead: 'a', ids: ['a D1', 'a D2', 'b D1', 'b D2'] } }];
    const stagesOf = (area: string, jobs: string[]) => {
      const ledger = ledgerFor(area);
      writeLedger(cfg, ledger);
      const statuses = fixShelfOf(cfg, ledger, [{ n: 1, dir, jobs, record: null }], {}, new Map(), live)?.statuses ?? {};
      return ['D1', 'D2'].map((id) => statuses[id]?.stage);
    };
    expect(stagesOf('a', ['a~b1'])).toEqual(['analyzing', 'analyzing']);
    expect(stagesOf('b', ['a~b1'])).toEqual(['written', 'analyzing']);
    expect(stagesOf('b', [])).toEqual([undefined, undefined]);
  });

  it("shows a finished batch's fixes as checking until the run's one verify, and never as not fixed for want of it", () => {
    const { cfg, git } = project();
    const commit = git('rev-parse', 'main');
    const ledger = { area: 'src', commit, files: ['src/f.ts'], occasions: [{}], defects: [1, 2, 3].map((k) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] })) };
    writeLedger(cfg, ledger);
    const runWith = (verify: object | null, finished: string | null = null) => {
      const batches = [{ n: 1, branch: 'b1', commits: 1, verify, defects: [], verdicts: [{ id: 'D1', verdict: 'fixed', line: null }, { id: 'D2', verdict: 'not fixed', line: null }] }];
      const areas = [{ area: 'src', ledgerCommit: commit, size: null, batches, landing: null, run: 1, dir: '/nowhere' }];
      return [{ n: 1, dir: '/nowhere', jobs: ['src~b2'], started: '2026-12-22T00:00:00Z', stage: finished ? 'ended' : 'fixing', record: { started: '2026-12-22T00:00:00Z', finished, areas }, areas }];
    };
    const live = [{ n: 1, ids: ['D1', 'D2'] }, { n: 2, ids: ['D3'] }];
    const tiles = (runs: ReturnType<typeof runWith>, out: typeof live | null) => {
      const fix = fixShelfOf(cfg, ledger, runs, {}, new Map(), out);
      const states = defectStatesOf({ ...ledger, fix }, runs);
      return ['D1', 'D2'].map((id) => [states.get(id)!.state, states.get(id)!.tile]);
    };
    expect(tiles(runWith(null), live)).toEqual([['fixing', 'checking'], ['open', 'not fixed']]);
    // The process died before the verify: open to a fixer again, with nothing found wrong.
    expect(tiles(runWith(null), null)[0]).toEqual(['open', 'waiting']);
    expect(tiles(runWith({ ok: false }), live)[0]).toEqual(['open', 'not fixed']);
    expect(tiles(runWith(null, '2026-12-22T01:00:00Z'), null)[0]).toEqual(['open', 'not fixed']);
  });

  it('shows a defect an earlier run left not fixed as being fixed while a later run has it out', () => {
    const { cfg, git } = project();
    const commit = git('rev-parse', 'main');
    const ledger = { area: 'src', commit, files: ['src/f.ts'], occasions: [{}], defects: [{ id: 'D1', claim: 'c', where: 'src/f.ts:1', sightings: [1] }] };
    writeLedger(cfg, ledger);
    const areas = [{ area: 'src', ledgerCommit: commit, size: null, batches: [{ n: 1, branch: 'b1', commits: 1, verify: { ok: true }, defects: [], verdicts: [{ id: 'D1', verdict: 'not fixed', line: null }] }], landing: null, run: 1, dir: '/nowhere' }];
    const runs = [{ n: 1, dir: '/nowhere', jobs: [], record: { started: '2026-12-21T00:00:00Z', finished: '2026-12-21T01:00:00Z', areas }, areas }, { n: 2, dir: '/nowhere', jobs: ['src~b1'], record: null }];
    expect(fixShelfOf(cfg, ledger, runs, {}, new Map(), [{ n: 1, ids: ['D1'] }])?.statuses.D1).toMatchObject({ status: 'fixing', run: 2 });
  });

  it('group the shelf as the live run sent them, then the plan\'s batches of the rest', () => {
    const { cfg, git } = project();
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 6 }, (_, k) => defect(k + 1)) };
    writeLedger(cfg, ledger);
    // A run started at a smaller size than the plan's now: two batches of two, D5 and D6 left for later.
    const live = [{ n: 1, ids: ['D3', 'D1'] }, { n: 2, ids: ['D2', 'D4'] }];
    const shelf = fixShelfOf(cfg, ledger, [], {}, new Map(), live);
    expect(shelf?.batches.map((b: { n: number; defects: { id: string }[] }) => [b.n, b.defects.map((d) => d.id)])).toEqual([[1, ['D3', 'D1']], [2, ['D2', 'D4']], [3, ['D5', 'D6']]]);
  });
});

describe('a fix plan beside the registry', () => {
  it('closes a defect carried to the area now holding its file', () => {
    const { cfg, git } = project();
    const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: [{}], defects: [{ id: 'D1', claim: 'c', where: 'src/f.ts:1', sightings: [1] }, { id: 'D2', claim: 'c', where: 'src/g.ts:1', sightings: [1], movedTo: { area: 'lib', id: 'D4' } }] };
    writeLedger(cfg, ledger);
    expect(ledger.defects.map(openTestFor(ledger, []))).toEqual([true, false]);
    expect(fixWorkOf(cfg, 'src', [], new Map())?.open).toBe(1);
    expect(fixStatusesFor(ledger, [])).toEqual({ D2: { status: 'moved', run: null, branch: null, why: 'moved to lib D4' } });
    // A flag or `fix` ruling on it belongs to its receiver, so the donor's shelf still shows it moved.
    const rulings = { D2: { id: 'D2', ruling: 'fix', why: 'real', date: '2026-12-07T00:00:00.000Z' } };
    expect(fixShelfOf(cfg, ledger, [], { src: ['D2'] }, new Map(), null, rulings)?.statuses.D2?.status).toBe('moved');
  });

  it('leaves out the defects the registry closed, on the shelf and in the queue alike', () => {
    const { cfg, git } = project();
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 9 }, (_, k) => defect(k + 1)) };
    writeLedger(cfg, ledger);
    const defects = ledger.defects.map((d, k) => ({ id: d.id, registry: { status: k < 5 ? 'fixed' : k === 5 ? 'declined' : 'open' } }));
    const lines = registryLinesIn(defects);
    expect([...registryFixedIn(lines)]).toEqual(['D1', 'D2', 'D3', 'D4', 'D5']);
    const ids = (shelf: { batches: { defects: { id: string }[] }[] } | null) => (shelf?.batches ?? []).flatMap((b) => b.defects.map((d) => d.id)).sort();
    expect(ids(fixShelfOf(cfg, ledger, [], {}, lines))).toEqual(['D7', 'D8', 'D9']);
    expect(ids(fixShelfOf(cfg, ledger, [], {}))).toHaveLength(9);
    expect(fixWorkOf(cfg, 'src', [], lines)?.open).toBe(3);
  });

  it('leaves out the defects a fix run settled without fixing, on the shelf and in the queue alike', () => {
    const { cfg, git } = project();
    const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
    const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 4 }, (_, k) => defect(k + 1)) };
    writeLedger(cfg, ledger);
    const verdicts = [{ id: 'D1', verdict: 'not a defect' }, { id: 'D2', verdict: 'duplicate', line: '[D2] claim 2 (scour), duplicate of [D1]. Same cause.' }, { id: 'D3', verdict: 'not fixed' }];
    const runs = [{ n: 1, dir: '/nowhere', jobs: [], record: { area: 'src', finished: 'now', batches: [{ n: 1, commits: 0, verdicts }] } }];
    expect(fixShelfOf(cfg, ledger, runs, {})?.statuses.D2).toMatchObject({ status: 'duplicate', of: 'D1' });
    const ids = (shelf: { batches: { defects: { id: string }[] }[] } | null) => (shelf?.batches ?? []).flatMap((b) => b.defects.map((d) => d.id)).sort();
    expect(ids(fixShelfOf(cfg, ledger, runs, {}))).toEqual(['D3', 'D4']);
    expect(fixWorkOf(cfg, 'src', runs)?.open).toBe(2);
  });
});
