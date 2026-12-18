import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { project } from './scourTestKit.ts';
import { ledgerOf, writeLedger } from './ledger.mjs';
import { ledgerListOf } from './saturationList.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { fixQueueIn, writeFixQueue } from './scourFixQueue.mjs';
import { scourHistoryIn } from './scourHistory.mjs';
import { guidedListIn } from './scourGuideList.mjs';

const defect = (k: number, area: string) => ({ id: `D${k}`, claim: `claim ${k}`, where: `${area}/x.ts:${k}`, sightings: [1] });
const verdict = (id: string, word: string) => ({ id, verdict: word, line: `[${id}] claim (scour): ${word}${word === 'fixed' ? ' 1234567890' : ''}` });

/** Two areas, each a ledger of three defects, and one finished, unlanded run over both. */
const twoAreaRun = (guided = false) => {
  const { cfg, root, git } = project(['a', 'b']);
  const commit = git('rev-parse', 'main');
  for (const area of ['a', 'b']) writeLedger(cfg, { area, commit, files: [`${area}/x.ts`], occasions: Array.from({ length: 10 }, (_, i) => ({ n: i + 1 })), defects: [1, 2, 3].map((k) => defect(k, area)) });
  const dir = join(cfg.state, 'scour', 'fix-4');
  mkdirSync(dir, { recursive: true });
  const batch = (verdicts: object[]) => ({ n: 1, branch: 'scour4-x-b1', verify: { ok: true }, defects: ['D1', 'D2', 'D3'].map((id) => ({ id })), costUsd: 1, verdicts });
  writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: 4, started: '2026-12-10T00:00:00Z', finished: '2026-12-10T01:00:00Z', ...(guided ? { guided: true } : {}), areas: [
    { area: 'a', ledgerCommit: commit, batches: [batch([verdict('D1', 'fixed'), verdict('D2', 'fixed'), verdict('D3', 'not fixed')])] },
    { area: 'b', ledgerCommit: commit, batches: [batch([verdict('D1', 'fixed'), verdict('D2', 'not a defect'), verdict('D3', 'question')])] },
  ] }));
  return { cfg, root };
};

describe('one tally of defect states', () => {
  it("a run's history row and its areas' queue rows sum to the same tally", () => {
    const { cfg, root } = twoAreaRun();
    writeFixQueue(cfg, ['a', 'b']);
    const list = ledgerListOf(cfg, root);
    const runs = fixRunsIn(cfg);
    const queue = fixQueueIn(cfg, list, runs);
    const rows = scourHistoryIn(cfg, list, runs, ledgerOf).filter((r: any) => r.kind === 'fix');
    expect(rows.map((r: any) => [r.run, r.areas, r.defects, r.usd])).toEqual([[4, ['a', 'b'], 6, 2]]);
    expect(rows[0]).not.toHaveProperty('area');
    expect(rows[0]).not.toHaveProperty('fixed');
    const sum = (key: string) => queue.reduce((n: number, r: any) => n + r.tally[key], 0);
    expect(rows[0].tally).toMatchObject({ open: 1, fixing: 0, fixed: 3, landing: 0, closed: 1, question: 1, closedBy: { dismissed: 1 } });
    for (const key of ['open', 'fixing', 'fixed', 'landing', 'closed', 'question']) expect(sum(key)).toBe(rows[0].tally[key]);
    expect(queue.map((r: any) => [r.area, r.open, r.questions])).toEqual([['a', 1, 0], ['b', 1, 1]]);
    // Each area's ledger serves its tally, and the run's row each area's share, which the page shows as they come.
    for (const r of queue) {
      expect(list.find((l: any) => l.id === r.area)?.tally).toEqual(r.tally);
      expect(rows[0].byArea[r.area].tally).toMatchObject(r.tally);
    }
    expect(rows[0].byArea.b.result).toBe('1 closed, 1 fixed, 1 question of 3');
    // Each area's part of the run's spend, served on its row and on its ledger, sums to the run's.
    expect([rows[0].byArea.a.usd, rows[0].byArea.b.usd]).toEqual([1, 1]);
    expect(list.filter((l: any) => l.id === l.area).map((l: any) => [l.id, l.cost.fixUsd, l.cost.perClosed])).toEqual([['a', 1, null], ['b', 1, 1]]);
  });

  it("counts a defect a later run settled in that run's row, not the earlier run's that left it", () => {
    const { cfg, root, git } = project(['a']);
    const commit = git('rev-parse', 'main');
    writeLedger(cfg, { area: 'a', commit, files: ['a/x.ts'], occasions: Array.from({ length: 10 }, (_, i) => ({ n: i + 1 })), defects: [1, 2, 3].map((k) => defect(k, 'a')) });
    const run = (n: number, ids: string[], verdicts: object[]) => {
      const dir = join(cfg.state, 'scour', `fix-${n}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'record.json'), JSON.stringify({ run: n, started: `2026-12-10T0${n}:00:00Z`, finished: `2026-12-10T0${n}:30:00Z`, areas: [
        { area: 'a', ledgerCommit: commit, batches: [{ n: 1, branch: `scour${n}-a-b1`, verify: { ok: true }, defects: ids.map((id) => ({ id })), verdicts }] },
      ] }));
    };
    run(4, ['D1', 'D2', 'D3'], [verdict('D1', 'fixed'), verdict('D2', 'fixed'), verdict('D3', 'not fixed')]);
    run(5, ['D3'], [verdict('D3', 'fixed')]);
    writeFixQueue(cfg, ['a']);
    const list = ledgerListOf(cfg, root);
    const runs = fixRunsIn(cfg);
    const rows = scourHistoryIn(cfg, list, runs, ledgerOf).filter((r: any) => r.kind === 'fix');
    const byRun = new Map(rows.map((r: any) => [r.run, r]));
    expect(byRun.get(4)).toMatchObject({ tally: { fixed: 2, open: 0, later: 1 }, result: '2 fixed, 1 taken by a later run of 3' });
    expect(byRun.get(5)).toMatchObject({ tally: { fixed: 1, later: 0 }, result: '1 fixed of 1' });
    // What run 5 took up again of run 4's, for a cycle that adds the two.
    expect(byRun.get(4).retaken).toEqual({ 5: { defects: 1, closed: 0 } });
    expect(byRun.get(5)).not.toHaveProperty('retaken');
    const [queued] = fixQueueIn(cfg, list, runs);
    expect(queued.tally.fixed).toBe(byRun.get(4).tally.fixed + byRun.get(5).tally.fixed);
  });

  it("gives a guided run's drive ls row the same tally as its history row", () => {
    const { cfg, root } = twoAreaRun(true);
    const list = ledgerListOf(cfg, root);
    const runs = fixRunsIn(cfg);
    const [history] = scourHistoryIn(cfg, list, runs, ledgerOf).filter((r: any) => r.kind === 'fix');
    const [row] = guidedListIn(cfg, root, runs).runs;
    expect(row.tally).toEqual(history.tally);
    expect(guidedListIn(cfg, root, runs, list).runs[0].tally).toEqual(history.tally);
    expect(row.tally).toMatchObject({ fixed: 3, closed: 1, question: 1, open: 1 });
  });
});
