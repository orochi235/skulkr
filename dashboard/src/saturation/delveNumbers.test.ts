import { describe, expect, it } from 'vitest';
import { delveNumbersOf, liveDelveNumberOf } from './delveNumbers';
import type { ScourHistoryRow } from './saturation.types';

const row = (area: string, started: string, extra: Partial<ScourHistoryRow> = {}) =>
  ({ kind: 'delve', area, ledger: area, started, ended: null, usd: 0, ...extra }) as ScourHistoryRow;

describe('delve numbers', () => {
  it('numbers each area\'s delves from its oldest, apart from fix runs and other areas', () => {
    const a1 = row('a', '2026-11-01'), a2 = row('a', '2026-11-03'), b1 = row('b', '2026-11-02');
    const fix = { ...row('a', '2026-11-02'), kind: 'fix' } as ScourHistoryRow;
    const n = delveNumbersOf([a2, fix, b1, a1]);
    expect([n.get(a1), n.get(a2), n.get(b1), n.get(fix)]).toEqual([1, 2, 1, undefined]);
  });

  it('gives a live delve its running row\'s number, or one past the area\'s delves before its first pass', () => {
    const rows = [row('a', '2026-11-01'), row('a', '2026-11-03', { running: true })];
    expect(liveDelveNumberOf(rows, 'a')).toBe(2);
    expect(liveDelveNumberOf(rows.slice(0, 1), 'a')).toBe(2);
    expect(liveDelveNumberOf([], 'a')).toBe(1);
  });
});
