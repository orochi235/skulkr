import { describe, expect, it } from 'vitest';
import { familyOf, hybridGroupFor, hybridPoolOf, nextHybridGroupOf } from './scourHybrid.mjs';

const row = (area: string, open: number, batches = 1) => ({ area, open, batches });
const areasOf = (group: { area: string }[] | null) => group?.map((r) => r.area) ?? null;

describe('familyOf', () => {
  it('splits an id at its dots, dropping a recut part\'s suffix', () => {
    expect(familyOf('layout.grid_2.cells')).toEqual(['layout', 'grid', 'cells']);
  });
});

describe('hybridPoolOf', () => {
  it('keeps small areas with a batch that no run holds, in name order', () => {
    const rows = [row('b.y', 4), row('big', 13), row('a.x', 3), row('questions', 2, 0), row('held', 5), row('empty', 0)];
    expect(areasOf(hybridPoolOf(rows, new Set(['held'])))).toEqual(['a.x', 'b.y']);
  });
});

describe('nextHybridGroupOf', () => {
  it('pools a family under its deepest prefix that reaches the floor', () => {
    const pool = hybridPoolOf([row('ui.grid.a', 7), row('ui.grid.b', 6), row('ui.strip', 5), row('core.x', 9)]);
    expect(areasOf(nextHybridGroupOf(pool))).toEqual(['ui.grid.a', 'ui.grid.b']);
  });

  it('counts a recut\'s parts as siblings', () => {
    const pool = hybridPoolOf([row('ui.grid_1', 6), row('ui.grid_2', 7)]);
    expect(areasOf(nextHybridGroupOf(pool))).toEqual(['ui.grid_1', 'ui.grid_2']);
  });

  it('makes no group from a family under the floor, or from unrelated areas', () => {
    expect(nextHybridGroupOf(hybridPoolOf([row('ui.a', 5), row('ui.b', 6), row('core.c', 9)]))).toBeNull();
    expect(nextHybridGroupOf(hybridPoolOf([row('ui.a', 5), row('ui.b', 6)]), { floor: 10 })).not.toBeNull();
  });

  it('packs to the target, skipping an area that would overshoot it by more than four, and stops at the area cap', () => {
    const pool = hybridPoolOf([row('ui.a', 9), row('ui.b', 12), row('ui.c', 6), row('ui.d', 5)]);
    expect(areasOf(nextHybridGroupOf(pool))).toEqual(['ui.a', 'ui.c', 'ui.d']);
    const many = hybridPoolOf(Array.from({ length: 12 }, (_, i) => row(`ui.a${String(i).padStart(2, '0')}`, 1)));
    expect(nextHybridGroupOf(many, { floor: 5 })).toHaveLength(10);
  });

  it('leaves big and held areas out', () => {
    expect(nextHybridGroupOf(hybridPoolOf([row('ui.a', 2), row('ui.b', 3), row('ui.big', 13)]))).toBeNull();
    expect(nextHybridGroupOf(hybridPoolOf([row('ui.a', 4), row('ui.b', 5), row('ui.held', 6)], new Set(['ui.held'])))).toBeNull();
  });
});

describe('hybridGroupFor', () => {
  it('puts the named area first and packs its siblings after it under the deepest prefix reaching the floor', () => {
    const pool = hybridPoolOf([row('ui.grid.a', 3), row('ui.grid.b', 4), row('ui.grid.c', 6), row('ui.strip', 9)]);
    expect(areasOf(hybridGroupFor(pool, 'ui.grid.c'))).toEqual(['ui.grid.c', 'ui.grid.a', 'ui.grid.b']);
  });

  it('takes its whole family when no prefix reaches the floor', () => {
    const pool = hybridPoolOf([row('ui.grid.a', 2), row('ui.strip', 3), row('core.x', 5)]);
    expect(areasOf(hybridGroupFor(pool, 'ui.grid.a'))).toEqual(['ui.grid.a', 'ui.strip']);
  });

  it('answers the area alone with no sibling in the pool, and null for an area the pool left out', () => {
    const pool = hybridPoolOf([row('ui.a', 2), row('core.x', 5), row('ui.big', 20), row('ui.held', 3)], new Set(['ui.held']));
    expect(areasOf(hybridGroupFor(pool, 'ui.a'))).toEqual(['ui.a']);
    expect(hybridGroupFor(pool, 'ui.big')).toBeNull();
    expect(hybridGroupFor(pool, 'ui.held')).toBeNull();
  });
});
