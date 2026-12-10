import { describe, expect, it } from 'vitest';
import { headerStatsOf, headerTotalsOf } from './HeaderStats';

describe('headerTotalsOf', () => {
  it('counts only areas\' own ledgers, so a set-aside one does not count its carried defects again', () => {
    const counts = (open: number, closed: number) => ({ open, closed, questions: 0 }) as never;
    const totals = headerTotalsOf([
      { id: 'a', area: 'a', counts: counts(2, 5) },
      { id: 'a.44b8f7d83e', area: 'a', counts: counts(30, 4) },
    ]);
    expect(totals).toEqual({ scoured: 1, open: 2, fixed: 5, questions: 0 });
  });
});

describe('headerStatsOf', () => {
  const base = { scoured: 3, open: 9, fixed: 4, questions: 0, spots: 0, going: null };

  it('counts ejected fixes with their own mark, only when there are some', () => {
    expect(headerStatsOf(base).map((s) => s.key)).not.toContain('ejected');
    const stat = headerStatsOf({ ...base, ejected: 2 }).find((s) => s.key === 'ejected');
    expect(stat).toMatchObject({ glyph: 'eject', value: '2', label: 'fixes ejected', tone: 'ejected' });
  });
});
