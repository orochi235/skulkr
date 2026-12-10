import { describe, expect, it } from 'vitest';
import { shelfCountsOf } from './FixShelf';
import { fixFactsOf } from './LedgerDetail';
import { planIdsOf, statesOf } from './fixStatus';
import type { DefectState, FixStatusEntry } from './saturation.types';

const fixed = (run: number): FixStatusEntry => ({ status: 'fixed', run, branch: `scour${run}-a-b1`, verified: true });

describe('the served states', () => {
  it('gives the shelf and its caption one answer over the plan, with the verdicts of its last run', () => {
    const shelf = {
      batches: [{ n: 1, defects: ['D1', 'D2', 'D3'].map((id) => ({ id, size: null, recurrent: false })) }],
      ask: [], lastRun: { n: 2, started: null, finished: null, ids: ['D1', 'D2', 'D8'] },
      statuses: { D1: fixed(2), D2: { status: 'not fixed', run: 2, branch: 'b', verified: true } as FixStatusEntry, D3: fixed(1), D8: fixed(2), D9: fixed(2) },
    };
    const unlanded: DefectState = { state: 'fixed', reason: null, run: 2, tile: 'merging' };
    const states = statesOf({ states: {
      D1: unlanded, D2: { state: 'closed', reason: 'registry', run: 2, tile: 'declined' }, D3: { state: 'closed', reason: 'landed', run: 1, tile: 'fixed' }, D8: unlanded, D9: unlanded,
    } });
    const plan = planIdsOf(shelf);
    expect(plan).toEqual({ batched: ['D1', 'D2', 'D3'], ran: ['D8'], extra: ['D9'], all: ['D1', 'D2', 'D3', 'D8', 'D9'] });
    expect(Object.fromEntries(shelfCountsOf(shelf, states))).toEqual({ merging: 3, fixed: 1, declined: 1 });
    expect(fixFactsOf(shelf, states)).toBe('Fix plan · 1 batches + 1 extra · 2 of 5 closed, 3 unlanded');
  });
});
