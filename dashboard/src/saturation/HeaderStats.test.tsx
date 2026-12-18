import { describe, expect, it } from 'vitest';
import { headerStatsOf, headerTotalsOf } from './HeaderStats';

describe('headerTotalsOf', () => {
  it('counts only areas\' own ledgers, so a set-aside one does not count its carried defects again', () => {
    const counts = (open: number, closed: number) => ({ open, unlanded: 1, closed, questions: 0 }) as never;
    const totals = headerTotalsOf([
      { id: 'a', area: 'a', counts: counts(2, 5) },
      { id: 'a.44b8f7d83e', area: 'a', counts: counts(30, 4) },
    ]);
    expect(totals).toEqual({ scoured: 1, open: 2, unlanded: 1, closed: 5, lifetime: null, questions: 0 });
  });

  it('takes the service\'s word for the defects ever found and closed, which count a carried one once', () => {
    const counts = { open: 1, unlanded: 0, closed: 5, questions: 0 } as never;
    expect(headerTotalsOf([{ id: 'a', area: 'a', counts }, { id: 'b', area: 'b', counts }], { found: 9, closed: 7 })).toMatchObject({ open: 2, closed: 7, lifetime: 9 });
  });
});

describe('headerStatsOf', () => {
  const base = { scoured: 3, open: 9, unlanded: 0, closed: 4, questions: 0, spots: 0, going: null };

  it('counts ejected fixes with their own mark, only when there are some', () => {
    expect(headerStatsOf(base).map((s) => s.key)).not.toContain('ejected');
    const stat = headerStatsOf({ ...base, ejected: 2 }).find((s) => s.key === 'ejected');
    expect(stat).toMatchObject({ glyph: 'eject', value: '2', label: 'fixes ejected', tone: 'ejected' });
  });

  it('appends fixes not yet landed to the closed readout as +n, only when there are some', () => {
    expect(headerStatsOf(base).find((s) => s.key === 'closed')).toMatchObject({ value: '4', label: 'closed' });
    const stats = headerStatsOf({ ...base, unlanded: 3 });
    expect(stats.map((s) => s.key)).not.toContain('unlanded');
    expect(stats.find((s) => s.key === 'closed')).toMatchObject({ glyph: 'ui:check', value: '4', more: { n: 3, tone: 'unlanded' }, label: 'closed, and 3 fixed, not landed' });
  });

  it('shows the defects ever found, only when the service says', () => {
    expect(headerStatsOf(base).map((s) => s.key)).not.toContain('lifetime');
    expect(headerStatsOf({ ...base, lifetime: 7678 }).find((s) => s.key === 'lifetime')).toMatchObject({ value: '7,678', label: 'defects found, lifetime' });
  });

  it('puts the areas scoured after every colored stat', () => {
    expect(headerStatsOf({ ...base, questions: 1, spots: 1, ejected: 1, lifetime: 5, going: '$0.60' }).map((s) => s.key))
      .toEqual(['open', 'questions', 'closed', 'spots', 'ejected', 'lifetime', 'scoured', 'going']);
  });

});
