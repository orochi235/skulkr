import { describe, expect, it } from 'vitest';
import { cycleCountsOf } from './cycleCounts';
import type { ScourHistoryRow } from './saturation.types';

const row = (r: Partial<ScourHistoryRow>): ScourHistoryRow => ({ kind: 'delve', ledger: 'a', area: null, started: null, ended: null, usd: 1, ...r });
const ledger = (area: string, carriedFrom?: string) => ({ id: area, area, ...(carriedFrom ? { carriedFrom } : {}) });

describe('cycleCountsOf', () => {
  it("counts each area's cycles as its Cycles table numbers them, its donor's included", () => {
    const rows = [
      row({ started: '1', from: 1, to: 3 }),
      row({ started: '2', kind: 'fix', ledger: null, areas: ['a', 'b'], run: 1 }),
      row({ started: '3', from: 4, to: 6 }),
      row({ started: '4', kind: 'fix', ledger: null, areas: ['a'], run: 2 }),
      row({ started: '5', from: 7, to: 7, running: true }),
      row({ started: '6', ledger: 'c', area: 'c', from: 1, to: 2 }),
    ];
    const counts = cycleCountsOf(rows, [ledger('a'), ledger('b'), ledger('c', 'b'), ledger('d'), { id: 'a.c0ffee0000', area: 'a' }]);
    expect(Object.fromEntries(counts)).toEqual({ a: 3, b: 1, c: 2, d: 0 });
  });
});
