import { describe, expect, it } from 'vitest';
import { cyclesOf } from './Cycles';
import type { ScourHistoryRow } from './saturation.types';

const row = (r: Partial<ScourHistoryRow>): ScourHistoryRow => ({ kind: 'delve', ledger: 'a', area: null, started: null, ended: null, usd: 1, ...r });

describe('an area\'s cycles', () => {
  it('gathers delves until a fix run closes them, oldest first, leaving other areas out', () => {
    const rows = [
      row({ started: '2026-11-29T05:00:00Z', kind: 'fix', ledger: null, area: 'a', run: 7, fixed: 5, defects: 6 }),
      row({ started: '2026-11-29T01:00:00Z', from: 1, to: 5, found: 9 }),
      row({ started: '2026-11-29T03:00:00Z', from: 6, to: 8, found: 2 }),
      row({ started: '2026-11-29T02:00:00Z', ledger: 'b' }),
      row({ started: '2026-11-29T09:00:00Z', from: 1, to: 6, found: 3, running: true }),
    ];
    const cycles = cyclesOf(rows, 'a');
    expect(cycles.map((c) => [c.delves.map((d) => d.from), c.fix?.run ?? null])).toEqual([[[1, 6], 7], [[1], null]]);
  });

  it('makes a fix run with no delve before it a cycle of its own', () => {
    expect(cyclesOf([row({ kind: 'fix', ledger: null, area: 'a', run: 3 })], 'a')).toEqual([{ delves: [], fix: expect.objectContaining({ run: 3 }) }]);
  });
});
