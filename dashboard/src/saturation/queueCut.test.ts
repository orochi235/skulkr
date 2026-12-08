import { describe, expect, it } from 'vitest';
import { afterQueueDrag, delveSidesOf, fixSidesOf, queuePlacesOf, runAboveCut, unqueuedOf } from './queueCut';
import type { FixQueueRow, ListedLedger } from './saturation.types';

const row = (area: string, more: Partial<FixQueueRow> = {}): FixQueueRow => ({ area, running: false, done: 0, batches: 1, open: 3, ...more });

describe("the fix queue's cut", () => {
  it('splits rows into live, above the cut and below, the cut on the first below', () => {
    expect(fixSidesOf([row('x', { running: true }), row('a', { run: true }), row('b'), row('c')]))
      .toEqual({ live: ['x'], run: ['a'], rest: ['b', 'c'], cut: 'b' });
    expect(fixSidesOf([row('a', { run: true })]).cut).toBeNull();
  });

  it('runs the queued areas above a moved cut, never the live rows', () => {
    const shown = ['x', 'a', 'b', 'c'];
    expect(runAboveCut(shown, 'c', ['x'])).toEqual(['a', 'b']);
    expect(runAboveCut(shown, 'a', ['x'])).toEqual([]);
    expect(runAboveCut(shown, 'x', ['x'])).toEqual([]);
  });

  it('keeps the cut in its gap for a drag on one side, and moves it for a row crossing it', () => {
    // Targets index a b | c d e with the cut a slot: c dragged to the top runs it; a dragged below stops running it.
    expect(afterQueueDrag(['a', 'b'], ['c', 'd', 'e'], ['c'], 0)).toMatchObject({ run: ['c', 'a', 'b'], bump: null });
    expect(afterQueueDrag(['a', 'b'], ['c', 'd', 'e'], ['a'], 5)).toMatchObject({ run: ['b'], bump: ['c', 'd', 'a'] });
    // The row just below the cut dropped just above it runs, with or without rows above; the last above dropped just
    // below it stops.
    expect(afterQueueDrag(['a'], ['b', 'c'], ['b'], 1)).toMatchObject({ run: ['a', 'b'], bump: null });
    expect(afterQueueDrag([], ['b', 'c'], ['b'], 0)).toMatchObject({ run: ['b'], bump: null });
    expect(afterQueueDrag(['a'], ['b', 'c'], ['a'], 2)).toMatchObject({ run: [], bump: ['a'] });
    // Within the rows below: the run is untouched, and the bump runs from the cut through the dragged row.
    expect(afterQueueDrag(['a'], ['b', 'c', 'd'], ['d'], 3)).toMatchObject({ run: ['a'], bump: ['b', 'd'] });
    // Within the rows above: their order changes, nothing is bumped.
    expect(afterQueueDrag(['a', 'b'], ['c'], ['b'], 0)).toMatchObject({ run: ['b', 'a'], bump: null });
  });

  it('moves a row to the head of the rows below the cut, as a double click does, and says the whole order', () => {
    expect(afterQueueDrag(['a', 'b'], ['c', 'd', 'e'], ['e'], 3)).toEqual({ run: ['a', 'b'], bump: ['e'], order: ['a', 'b', 'e', 'c', 'd'] });
  });

  it("numbers an area's places as the queue lists do, marking those a drain takes", () => {
    const delve = { queue: ['p', 'a', 'b', 'c'], planned: 1, cut: ['a'], delving: false };
    const fix = [row('x', { running: true }), row('a', { run: true }), row('c')];
    expect(queuePlacesOf('c', delve, fix)).toEqual([{ queue: 'delve', place: 3, above: false }, { queue: 'fix', place: 2, above: false }]);
    expect(queuePlacesOf('a', delve, fix)).toEqual([{ queue: 'delve', place: 1, above: true }, { queue: 'fix', place: 1, above: true }]);
    expect(queuePlacesOf('p', delve, fix)).toEqual([{ queue: 'delve', place: 'planned', above: true }]);
    expect(queuePlacesOf('x', { ...delve, delving: true }, fix)).toEqual([{ queue: 'delve', place: 'now', above: true }, { queue: 'fix', place: 'now', above: true }]);
    expect(queuePlacesOf('z', delve, fix)).toEqual([]);
  });

  it("splits the delve queue into planned, above the cut and below, keeping the listing's order", () => {
    expect(delveSidesOf(['p', 'a', 'b', 'c'], 1, ['a'])).toEqual({ planned: ['p'], run: ['a'], rest: ['b', 'c'] });
    expect(delveSidesOf(['a', 'b'], 0, [])).toEqual({ planned: [], run: [], rest: ['a', 'b'] });
  });
});

describe('the areas the fix queue leaves out', () => {
  const ledger = (id: string, open: number, more: Partial<ListedLedger> = {}) =>
    ({ id, area: id, counts: { open }, running: null, stopped: 'gate', ...more }) as unknown as ListedLedger;

  it('lists every area with open defects and no row, most open first, with why it waits', () => {
    expect(unqueuedOf([row('q')], [
      ledger('q', 5), ledger('clean', 0), ledger('a', 2), ledger('b', 7, { stopped: null }),
      ledger('c', 1, { running: { does: 'delve' } as ListedLedger['running'] }), ledger('a.15b8b28999', 9, { area: 'a' }),
    ])).toEqual([{ area: 'b', why: 'delve unfinished' }, { area: 'a', why: 'not queued' }, { area: 'c', why: 'delving' }]);
  });
});
