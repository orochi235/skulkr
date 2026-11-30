import { describe, expect, it } from 'vitest';
import { delveNumbersOf, liveDelveNumberOf } from './delveNumbers';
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

  it('gives a live delve its running row\'s number, or one past every delve before its first pass', () => {
    const rows = [row('a', '2026-11-01'), row('b', '2026-11-02'), row('a', '2026-11-03', { running: true })];
    expect(liveDelveNumberOf(rows, 'a')).toBe(3);
    expect(liveDelveNumberOf(rows.slice(0, 2), 'a')).toBe(3);
    expect(liveDelveNumberOf([], 'a')).toBe(1);
  });
});
