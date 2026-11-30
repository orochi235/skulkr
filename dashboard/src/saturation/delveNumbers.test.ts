import { describe, expect, it } from 'vitest';
import { delveNumbersOf, liveDelveNumbersFor } from './delveNumbers';
import type { ScourHistoryRow } from './saturation.types';

const row = (area: string, started: string, extra: Partial<ScourHistoryRow> = {}) =>
  ({ kind: 'delve', area, ledger: area, started, ended: null, usd: 0, ...extra }) as ScourHistoryRow;

describe('delve numbers', () => {
  it('numbers every area\'s delves together from the oldest, leaving fix runs out', () => {
    const a1 = row('a', '2026-11-01'), a2 = row('a', '2026-11-03'), b1 = row('b', '2026-11-02');
    const fix = { ...row('a', '2026-11-02'), kind: 'fix' } as ScourHistoryRow;
    const n = delveNumbersOf([a2, fix, b1, a1]);
    expect([n.get(a1), n.get(b1), n.get(a2), n.get(fix)]).toEqual([1, 2, 3, undefined]);
  });

  it('gives a live delve its running row\'s number, and those with no row yet the next ones, in the order they started', () => {
    const rows = [row('a', '2026-11-01'), row('b', '2026-11-02'), row('a', '2026-11-03', { running: true })];
    const live = (...areas: string[]) => areas.map((area, i) => ({ area, since: `2026-11-1${i}` }));
    expect([...liveDelveNumbersFor(rows, live('a'))]).toEqual([['a', 3]]);
    expect([...liveDelveNumbersFor(rows.slice(0, 2), live('a'))]).toEqual([['a', 3]]);
    expect([...liveDelveNumbersFor([], live('a'))]).toEqual([['a', 1]]);
    expect(Object.fromEntries(liveDelveNumbersFor(rows, live('c', 'a', 'b')))).toEqual({ c: 4, a: 3, b: 5 });
  });
});
