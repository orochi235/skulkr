import { describe, expect, it } from 'vitest';
import { delveFigureOf, delvingText } from './DelveList';
import { fixingCellsOf, liveDelvesOf, modesFor, queueIdsFor } from './ScourQueue';
import type { ListedLedger } from './saturation.types';

describe('fixingCellsOf', () => {
  const row = { area: 'a', running: true, batches: 3, open: null, phase: 'verifying' };

  it('names the batch under way as an index, never past the last', () => {
    expect(fixingCellsOf({ ...row, done: 1 })).toEqual({ step: 'verifying', batch: '2/3', defects: null });
    expect(fixingCellsOf({ ...row, done: 3 }).batch).toBe('3/3');
  });

  it("puts the run's defects in their column, and the step's own count after the phase only without them", () => {
    expect(fixingCellsOf({ ...row, done: 1, progress: { done: 3, of: 8 }, defects: { done: 16, of: 21 } })).toEqual({ step: 'verifying', batch: '2/3', defects: '16/21' });
    expect(fixingCellsOf({ ...row, done: 1, progress: { done: 3, of: 8 } })).toEqual({ step: 'verifying 3/8', batch: '2/3', defects: null });
  });

  it('counts on from the batches done when the total is unknown', () => {
    expect(fixingCellsOf({ ...row, batches: null, done: 1 }).batch).toBe('2/?');
  });

  it('captions a spot fix', () => {
    expect(fixingCellsOf({ ...row, phase: 'fixing', spot: true, done: 0 }).step).toBe('spot-fixing');
  });
});

describe('queueIdsFor', () => {
  it("numbers the fix queue's waiting areas only, as its list does", () => {
    const row = (area: string, running: boolean) => ({ area, running, done: 0, batches: 1, open: 3 });
    expect(queueIdsFor('fix', ['d'], [row('a', true), row('b', false), row('c', true), row('e', false)])).toEqual(['b', 'e']);
    expect(queueIdsFor('delve', ['d'], [row('a', true)])).toEqual(['d']);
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
    expect(modesFor(false).map((m) => m.value)).toEqual(['delve', 'fix', 'history']);
    expect(modesFor(true).map((m) => m.value)).toEqual(['delve', 'fix', 'split', 'history']);
    expect(queueIdsFor('split', ['d'], [], [{ area: 'p', parts: ['p_1', 'p_2'], open: 2, held: null }])).toEqual(['p']);
  });
});

describe('the Delve list figures', () => {
  const ledger = { counts: { open: 4 }, nextNew: 0.25, unseen: 1.5, distinct: 9 } as unknown as ListedLedger;

  it('sorts by open defects, not every defect found, and by the chance and the estimate left', () => {
    expect(['open', 'chance', 'left', 'area'].map((c) => delveFigureOf(ledger, c))).toEqual([4, 0.25, 1.5, undefined]);
    expect(delveFigureOf(undefined, 'open')).toBeUndefined();
  });
});
