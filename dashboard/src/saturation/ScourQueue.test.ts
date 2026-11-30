import { describe, expect, it } from 'vitest';
import { delveRowClassFor, delvingText, fixingText, liveDelvesOf, queueIdsFor } from './ScourQueue';
import type { SaturationLedger } from './saturation.types';

describe('fixingText', () => {
  const row = { area: 'a', running: true, batches: 3, open: null, phase: 'verifying' };

  it('names the batch under way as an index, never past the last', () => {
    expect(fixingText({ ...row, done: 1 })).toBe('verifying 2/3');
    expect(fixingText({ ...row, done: 3 })).toBe('verifying 3/3');
  });

  it("counts the run's defects across batches over the step's own count", () => {
    expect(fixingText({ ...row, done: 1, progress: { done: 3, of: 8 }, defects: { done: 16, of: 21 } })).toBe('verifying 2/3 · 16/21');
    expect(fixingText({ ...row, done: 1, progress: { done: 3, of: 8 } })).toBe('verifying 2/3 · 3/8');
  });

  it('counts on from the batches done when the total is unknown', () => {
    expect(fixingText({ ...row, batches: null, done: 1 })).toBe('verifying 2/?');
  });
});

describe('delveRowClassFor', () => {
  it('rules under the last planned row only when ranked rows follow it', () => {
    expect(delveRowClassFor(1, 2, 5, false)).toMatch(/lastPlanned/);
    expect(delveRowClassFor(0, 2, 5, false)).not.toMatch(/lastPlanned/);
    expect(delveRowClassFor(1, 2, 2, false)).not.toMatch(/lastPlanned/);
    expect(delveRowClassFor(0, 0, 5, false)).not.toMatch(/lastPlanned/);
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
  const ledger = (id: string, does: string | null, area = id) => ({ id, area, occasions: 3, running: does === undefined ? null : { does, max: 40 } }) as unknown as SaturationLedger;

  it('takes each area a live delve holds, not a fix run, a held lease, or a set-aside ledger', () => {
    const ledgers = [ledger('a', 'delve'), ledger('b', 'fix'), ledger('c', null), ledger('d.9c4522d635', 'delve', 'd'), { ...ledger('e', 'delve'), running: null }];
    expect(liveDelvesOf(ledgers).map((l) => l.id)).toEqual(['a']);
  });

  it('names the pass under way of the delve\'s most', () => {
    expect(delvingText(ledger('a', 'delve'))).toBe('pass 4/40');
  });
});
