import { describe, expect, it } from 'vitest';
import { costOf, detectUsdOf, runCostOf } from './defectCost.mjs';
import { groupSharesOf } from './guidedCost.mjs';

const verdicts = (fixed: number, notFixed: number, dismissed = 0) => [
  ...Array.from({ length: fixed }, (_, k) => ({ id: `D${k + 1}`, verdict: 'fixed' })),
  ...Array.from({ length: notFixed }, (_, k) => ({ id: `D${fixed + k + 1}`, verdict: 'not fixed' })),
  ...Array.from({ length: dismissed }, (_, k) => ({ id: `D${fixed + notFixed + k + 1}`, verdict: k % 2 ? 'duplicate' : 'not a defect' })),
];

describe('defect cost', () => {
  it("splits a group's session cost by defects closed per area", () => {
    // Each member's transcript search finds the one session: $9 once, never $9 a member.
    expect(groupSharesOf(9, [verdicts(2, 1), verdicts(1, 0), verdicts(0, 4)])).toEqual([6, 3, 0]);
    // A dismissal closes a defect as a fix does, so a member that only dismissed takes its share.
    expect(groupSharesOf(8, [verdicts(1, 0), verdicts(0, 2, 2), verdicts(0, 0, 1)])).toEqual([2, 4, 2]);
    // A session that closed nothing still cost something: split by what each member held.
    expect(groupSharesOf(8, [verdicts(0, 3), verdicts(0, 1)])).toEqual([6, 2]);
    expect(groupSharesOf(5, [[], []])).toEqual([0, 0]);
  });

  it("an area's detect and fix spend sum to what its ledger and runs recorded", () => {
    type Batch = { cost: number | null; verdicts?: { id: string; verdict: string }[] };
    const run = (n: number, areas: { area: string; batches: Batch[] }[]) => ({
      n, dir: `/s/fix-${n}`, jobs: [], record: { areas: areas.map((a) => ({ area: a.area, batches: a.batches.map((b, k) => ({ n: k + 1, costUsd: b.cost, verdicts: b.verdicts ?? [] })) })) },
    });
    const v = (id: string, verdict: string) => ({ id, verdict });
    const runs = [
      run(1, [{ area: 'x', batches: [{ cost: 3, verdicts: [v('D1', 'fixed'), v('D4', 'fixed'), v('D6', 'fixed')] }, { cost: null }] }]),
      run(2, [{ area: 'x', batches: [{ cost: 2, verdicts: [v('D2', 'not a defect'), v('D3', 'fixed'), v('D7', 'question'), v('D8', 'fixed')] }] }, { area: 'y', batches: [{ cost: 4 }] }]),
      run(3, [{ area: 'z', batches: [{ cost: 7, verdicts: [v('D9', 'fixed')] }] }]),
    ];
    expect(runCostOf(runs[1]!)).toEqual({ usd: 6, byArea: { x: 2, y: 4 } });
    // A cost no batch knows is unknown, not free: an area's, and the run's where no area's is known.
    const unpriced = run(4, [{ area: 'x', batches: [{ cost: null }, { cost: null }] }, { area: 'y', batches: [{ cost: 1.5 }, { cost: null }] }]);
    expect(runCostOf(unpriced)).toEqual({ usd: 1.5, byArea: { x: null, y: 1.5 } });
    expect(runCostOf(run(5, [{ area: 'x', batches: [{ cost: null }] }]))).toEqual({ usd: null, byArea: { x: null } });
    const ledger = {
      id: 'x', area: 'x',
      occasions: [{ n: 1, costUsd: 1 }, { n: 2, costUsd: 2.5 }, { n: 3 }],
      defects: ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10'].map((id) => ({ id })),
      states: {
        D1: { state: 'closed', reason: 'landed', run: 1 },
        D2: { state: 'closed', reason: 'dismissed', run: 2 },
        D3: { state: 'fixed', reason: null, run: 2 },
        // Closings that are not this area's runs' own: the registry, a ruling, a filing, a move, a carry.
        D4: { state: 'closed', reason: 'registry', run: 1 },
        D5: { state: 'closed', reason: 'moved', run: null },
        D6: { state: 'closed', reason: 'filed', run: 1 },
        D7: { state: 'closed', reason: 'dismissed', run: 2 },
        D8: { state: 'closed', reason: 'ruled fixed', run: 2 },
        D9: { state: 'closed', reason: 'landed', run: 3 },
        D10: { state: 'open', reason: null, run: null },
      },
    };
    expect(detectUsdOf(ledger)).toBe(3.5);
    expect(costOf(ledger, runs)).toEqual({ fixUsd: 5, perFound: 0.35, perClosed: 2.5 });
    const costs = runs.map(runCostOf);
    const areas = ['x', 'y', 'z'].map((area) => costOf({ id: area, area, occasions: [], defects: [] }, runs, costs));
    expect(areas.reduce((sum, c) => sum + c.fixUsd, 0)).toBe(runs.reduce((sum, r) => sum + (runCostOf(r).usd ?? 0), 0));
    expect(areas[1]).toEqual({ fixUsd: 4, perFound: null, perClosed: null });
    // A set-aside ledger (`<area>.<commit>`) counts only runs on its own id, not its area's.
    expect(costOf({ ...ledger, id: 'x.abc', states: null }, runs)).toMatchObject({ fixUsd: 0, perClosed: null });
  });
});
