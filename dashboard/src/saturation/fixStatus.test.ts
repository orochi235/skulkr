import { describe, expect, it } from 'vitest';
import { shelfCountsOf } from './FixShelf';
import { fixFactsOf } from './LedgerDetail';
import { defectStatesOf, planIdsOf, stateAt, stateCountsOf } from './fixStatus';
import type { FixStatusEntry } from './saturation.types';

const fixed = (run: number): FixStatusEntry => ({ status: 'fixed', run, branch: `scour${run}-a-b1`, verified: true });
const reg = (status: string) => ({ status });

describe('defectStatesOf', () => {
  it('reads one state per defect from its fix entry, its registry line and its run landing', () => {
    const states = defectStatesOf({
      fix: { ask: ['D7'], statuses: {
        D1: fixed(1), D2: fixed(2), D3: fixed(2), D4: { status: 'not fixed', run: 1, branch: 'b', verified: true },
        D5: { status: 'fixing', run: 2, branch: null, stage: 'checking' }, D6: { ...fixed(2), verified: false },
      } },
      defects: [{ id: 'D1', registry: null }, { id: 'D3', registry: reg('fixed') }, { id: 'D4', registry: reg('declined') }, { id: 'D8', registry: reg('question') }],
      fixLandings: [{ run: 1 }],
    });
    const row = (id: string) => { const s = stateAt(states, id); return [s.tile, s.closed, s.merging, s.held]; };
    expect(row('D1')).toEqual(['fixed', true, false, false]);
    expect(row('D2')).toEqual(['merging', false, true, false]);
    // The registry says fixed: fixed, though its own run has not landed.
    expect(row('D3')).toEqual(['fixed', true, false, false]);
    expect(row('D4')).toEqual(['declined', true, false, false]);
    expect(row('D5')).toEqual(['checking', false, false, false]);
    // A fix whose verify failed is not a fix.
    expect(row('D6')).toEqual(['not fixed', false, false, false]);
    expect(row('D7')).toEqual(['waiting', false, false, true]);
    expect(row('D8')).toEqual(['waiting', false, false, true]);
  });

  it('gives the shelf, its caption and the counts one answer over the plan, with the verdicts of its last run', () => {
    const shelf = {
      batches: [{ n: 1, defects: ['D1', 'D2', 'D3'].map((id) => ({ id, size: null, recurrent: false })) }],
      ask: [], lastRun: { n: 2, started: null, finished: null, ids: ['D1', 'D2', 'D8'] },
      statuses: { D1: fixed(2), D2: { status: 'not fixed', run: 2, branch: 'b', verified: true } as FixStatusEntry, D3: fixed(1), D8: fixed(2), D9: fixed(2) },
    };
    const states = defectStatesOf({ fix: shelf, defects: [{ id: 'D2', registry: reg('declined') }], fixLandings: [{ run: 1 }] });
    const plan = planIdsOf(shelf);
    expect(plan).toEqual({ batched: ['D1', 'D2', 'D3'], ran: ['D8'], extra: ['D9'], all: ['D1', 'D2', 'D3', 'D8', 'D9'] });
    const counts = stateCountsOf(states, plan.all);
    expect(counts).toMatchObject({ fixed: 2, merging: 3, open: 3, ignored: 1 });
    const tiles = Object.fromEntries(shelfCountsOf(shelf, states));
    expect(tiles).toEqual({ merging: counts.merging, fixed: counts.fixed - counts.ignored, declined: counts.ignored });
    expect(fixFactsOf(shelf, states)).toBe('Fix plan · 1 batches + 1 extra · 2 of 5 fixed, 3 merging');
  });
});
