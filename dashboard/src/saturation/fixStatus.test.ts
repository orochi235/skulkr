import { describe, expect, it } from 'vitest';
import { shelfCountsOf } from './FixShelf';
import { originalTileOf, planIdsOf, statesOf } from './fixStatus';
import type { DefectState, FixStatusEntry } from './saturation.types';

const fixed = (run: number): FixStatusEntry => ({ status: 'fixed', run, branch: `scour${run}-a-b1`, verified: true });

describe('the served states', () => {
  it('gives the shelf one answer over the plan, with the verdicts of its last run', () => {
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
  });

  it("colors a duplicate by its original's tile, through a duplicate of a duplicate, and by none where that is unknown", () => {
    const dup = (of?: string): FixStatusEntry => ({ status: 'duplicate', run: 1, branch: null, ...(of ? { of } : {}) });
    const closed = (tile: DefectState['tile']): DefectState => ({ state: 'closed', reason: null, run: 1, tile });
    const states = statesOf({ states: { D1: closed('stale'), D2: closed('duplicate'), D3: closed('duplicate'), D4: closed('duplicate'), D5: closed('duplicate'), D6: closed('duplicate') } });
    const statuses = { D2: dup('D1'), D3: dup('D2'), D4: dup(), D5: dup('D6'), D6: dup('D5') };
    expect(['D1', 'D2', 'D3', 'D4', 'D5'].map((id) => originalTileOf(statuses, states, id))).toEqual([null, 'stale', 'stale', null, null]);
  });
});
