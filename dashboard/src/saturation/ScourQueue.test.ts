import { describe, expect, it } from 'vitest';
import { delveFigureOf, delvingText } from './DelveList';
import { fixingCellsOf, liveDelvesOf, modesFor, queueIdsFor } from './ScourQueue';
import type { ListedLedger } from './saturation.types';

describe('fixingCellsOf', () => {
  const row = { area: 'a', running: true, batches: 3, open: null, phase: 'verifying' };

  it("puts the run's defects in their column, and the step's own count after the phase only without them", () => {
    expect(fixingCellsOf({ ...row, done: 1, progress: { done: 3, of: 8 }, defects: { done: 16, of: 21 } })).toEqual({ step: 'verifying', defects: '16/21' });
    expect(fixingCellsOf({ ...row, done: 1, progress: { done: 3, of: 8 } })).toEqual({ step: 'verifying 3/8', defects: null });
  });

  it('captions a spot fix', () => {
    expect(fixingCellsOf({ ...row, phase: 'fixing', spot: true, done: 0 }).step).toBe('spot-fixing');
  });
});

describe('modesFor', () => {
  it('offers Triage only while an area waits for triage or its drain runs, as Split', () => {
    expect(modesFor(false, true).map((m) => m.value)).toEqual(['delve', 'triage', 'fix']);
    expect(modesFor(true, false).map((m) => m.value)).toEqual(['delve', 'fix', 'split']);
  });
});

describe('queueIdsFor', () => {
  it("numbers the fix queue's waiting areas only, as its list does", () => {
    const row = (area: string, running: boolean) => ({ area, running, done: 0, batches: 1, open: 3 });
    expect(queueIdsFor('fix', ['d'], [row('a', true), row('b', false), row('c', true), row('e', false)])).toEqual(['b', 'e']);
    expect(queueIdsFor('delve', ['d'], [row('a', true)])).toEqual(['d']);
    expect(queueIdsFor('triage', ['d'], [], [], [{ area: 't', awaiting: 1, unread: 0, held: null }])).toEqual(['t']);
  });
});

describe('the live delves the Delve list heads', () => {
  const ledger = (id: string, does: string | null, area = id) => ({ id, area, occasions: 3, running: does === undefined ? null : { does, max: 40 } }) as unknown as ListedLedger;

  it('takes each area a live delve holds, not a fix run, a held lease, or a set-aside ledger', () => {
    const ledgers = [ledger('a', 'delve'), ledger('b', 'fix'), ledger('c', null), ledger('d.9c4522d635', 'delve', 'd'), { ...ledger('e', 'delve'), running: null }];
    expect(liveDelvesOf(ledgers).map((l) => l.id)).toEqual(['a']);
  });

  it('names the pass under way of the delve\'s most', () => {
    expect(delvingText(ledger('a', 'delve'))).toBe('pass 4/40');
  });
});

describe('the Split mode', () => {
  it('shows only while a parent waits to split, and numbers the parents on the map', () => {
    expect(modesFor(false).map((m) => m.value)).toEqual(['delve', 'fix']);
    expect(modesFor(true).map((m) => m.value)).toEqual(['delve', 'fix', 'split']);
    expect(queueIdsFor('split', ['d'], [], [{ area: 'p', parts: ['p_1', 'p_2'], open: 2, held: null }])).toEqual(['p']);
  });
});

describe('the Delve list figures', () => {
  const ledger = { counts: { open: 4 }, nextNew: 0.25, unseen: 1.5, distinct: 9 } as unknown as ListedLedger;

  it('sorts by open defects, not every defect found, and by the chosen metric, the chance by default', () => {
    expect(['open', 'metric', 'area'].map((c) => delveFigureOf(ledger, c))).toEqual([4, 0.25, undefined]);
    expect(delveFigureOf(ledger, 'metric', 'left')).toBe(1.5);
    expect(delveFigureOf(undefined, 'open')).toBeUndefined();
  });
});
