import { describe, expect, it } from 'vitest';
import { headAfterDrag, movedOrder, nextSort, sortedRows } from './queueOrder';

describe('movedOrder', () => {
  it('moves the dragged rows to the target, an index before the move', () => {
    expect(movedOrder(['a', 'b', 'c', 'd'], ['d'], 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(movedOrder(['a', 'b', 'c', 'd'], ['a'], 3)).toEqual(['b', 'c', 'a', 'd']);
    expect(movedOrder(['a', 'b', 'c', 'd'], ['a'], 4)).toEqual(['b', 'c', 'd', 'a']);
  });
});

describe('headAfterDrag', () => {
  it('bumps the new order through the dragged row: up, only what is above it', () => {
    expect(headAfterDrag(['a', 'b', 'c', 'd'], ['d'], 1)).toEqual(['a', 'd']);
    expect(headAfterDrag(['a', 'b', 'c', 'd'], ['c'], 0)).toEqual(['c']);
  });

  it('down, every row it passed too, so they stay above it', () => {
    expect(headAfterDrag(['a', 'b', 'c', 'd'], ['a'], 3)).toEqual(['b', 'c', 'a']);
  });
});

describe('nextSort', () => {
  it('cycles a column ascending, descending, then queue order, and starts a new column ascending', () => {
    expect(nextSort(null, 'open')).toEqual({ column: 'open', dir: 'asc' });
    expect(nextSort({ column: 'open', dir: 'asc' }, 'open')).toEqual({ column: 'open', dir: 'desc' });
    expect(nextSort({ column: 'open', dir: 'desc' }, 'open')).toBeNull();
    expect(nextSort({ column: 'open', dir: 'desc' }, 'area')).toEqual({ column: 'area', dir: 'asc' });
  });

  it('starts a numeric column largest first, then ascending, then queue order', () => {
    expect(nextSort(null, 'open', true)).toEqual({ column: 'open', dir: 'desc' });
    expect(nextSort({ column: 'open', dir: 'desc' }, 'open', true)).toEqual({ column: 'open', dir: 'asc' });
    expect(nextSort({ column: 'open', dir: 'asc' }, 'open', true)).toBeNull();
  });
});

describe('sortedRows', () => {
  const open: Record<string, number | null> = { a: 3, b: null, c: 9, d: 3 };
  const valueOf = (id: string) => open[id];

  it('keeps queue order with no sort, and among ties', () => {
    expect(sortedRows(['a', 'b', 'c', 'd'], null, valueOf)).toEqual(['a', 'b', 'c', 'd']);
    expect(sortedRows(['d', 'a'], { column: 'open', dir: 'asc' }, valueOf)).toEqual(['d', 'a']);
  });

  it('sorts a row with no value as -1', () => {
    expect(sortedRows(['a', 'b', 'c', 'd'], { column: 'open', dir: 'asc' }, valueOf)).toEqual(['b', 'a', 'd', 'c']);
    expect(sortedRows(['a', 'b', 'c', 'd'], { column: 'open', dir: 'desc' }, valueOf)).toEqual(['c', 'a', 'd', 'b']);
  });
});
