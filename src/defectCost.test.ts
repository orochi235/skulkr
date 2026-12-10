import { describe, expect, it } from 'vitest';
import { costOf, runCostOf } from './defectCost.mjs';
import { groupSharesOf } from './guidedCost.mjs';

const verdicts = (fixed: number, notFixed: number) => [
  ...Array.from({ length: fixed }, (_, k) => ({ id: `D${k + 1}`, verdict: 'fixed' })),
  ...Array.from({ length: notFixed }, (_, k) => ({ id: `D${fixed + k + 1}`, verdict: 'not fixed' })),
];

describe('defect cost', () => {
  it("splits a group's session cost by defects closed per area", () => {
    // Each member's transcript search finds the one session: $9 once, never $9 a member.
    expect(groupSharesOf(9, [verdicts(2, 1), verdicts(1, 0), verdicts(0, 4)])).toEqual([6, 3, 0]);
    // A session that closed nothing still cost something: split by what each member held.
    expect(groupSharesOf(8, [verdicts(0, 3), verdicts(0, 1)])).toEqual([6, 2]);
    expect(groupSharesOf(5, [[], []])).toEqual([0, 0]);
  });

  it("an area's detect and fix spend sum to what its ledger and runs recorded", () => {
    const run = (n: number, areas: { area: string; costs: (number | null)[] }[]) => ({
      n, dir: `/s/fix-${n}`, jobs: [], record: { areas: areas.map((a) => ({ area: a.area, batches: a.costs.map((costUsd, k) => ({ n: k + 1, costUsd })) })) },
    });
    const runs = [run(1, [{ area: 'x', costs: [3, null] }]), run(2, [{ area: 'x', costs: [2] }, { area: 'y', costs: [4] }]), run(3, [{ area: 'z', costs: [7] }])];
    expect(runCostOf(runs[1]!)).toEqual({ usd: 6, byArea: { x: 2, y: 4 } });
    const ledger = {
      id: 'x', area: 'x',
      occasions: [{ n: 1, costUsd: 1 }, { n: 2, costUsd: 2.5 }, { n: 3 }],
      defects: [{ id: 'D1' }, { id: 'D2' }, { id: 'D3' }, { id: 'D4' }, { id: 'D5' }],
      states: {
        D1: { state: 'closed', reason: 'landed', run: 1 },
        D2: { state: 'closed', reason: 'dismissed', run: 2 },
        D3: { state: 'fixed', reason: null, run: 2 },
        D4: { state: 'closed', reason: 'registry', run: null },
        D5: { state: 'open', reason: null, run: null },
      },
    };
    expect(costOf(ledger, runs)).toEqual({ detectUsd: 3.5, fixUsd: 5, perFound: 0.7, perClosed: 2.5 });
    const areas = ['x', 'y', 'z'].map((area) => costOf({ id: area, area, occasions: [], defects: [] }, runs));
    expect(areas.reduce((sum, c) => sum + c.fixUsd, 0)).toBe(runs.reduce((sum, r) => sum + runCostOf(r).usd, 0));
    expect(areas[1]).toEqual({ detectUsd: 0, fixUsd: 4, perFound: null, perClosed: null });
    // A set-aside ledger (`<area>.<commit>`) counts only runs on its own id, not its area's.
    expect(costOf({ ...ledger, id: 'x.abc', states: null }, runs)).toMatchObject({ fixUsd: 0, perClosed: null });
  });
});
