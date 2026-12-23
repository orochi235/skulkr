import { describe, expect, it } from 'vitest';
import { headerStatsOf, headerTotalsOf, projectLinesOf } from './HeaderStats';

describe('headerTotalsOf', () => {
  it('counts only areas\' own ledgers, so a set-aside one does not count its carried defects again', () => {
    const counts = (open: number, closed: number) => ({ open, unlanded: 1, closed, questions: 0, fixing: 0 }) as never;
    const totals = headerTotalsOf([
      { id: 'a', area: 'a', counts: counts(2, 5) },
      { id: 'a.44b8f7d83e', area: 'a', counts: counts(30, 4) },
    ]);
    expect(totals).toEqual({ scoured: 1, untriaged: 0, questions: 0, open: 2, ejected: 0, fixing: 0, unlanded: 1, closed: 5 });
  });

  it('counts the served questions list over the ledgers\' tallies, where there is one', () => {
    const counts = { open: 1, unlanded: 0, closed: 0, questions: 1 } as never;
    expect(headerTotalsOf([{ id: 'a', area: 'a', counts }], null).questions).toBe(1);
    expect(headerTotalsOf([{ id: 'a', area: 'a', counts }], null, 3).questions).toBe(3);
  });

  it('takes the service\'s word for the defects closed, which counts a carried one once', () => {
    const counts = { open: 1, unlanded: 0, closed: 5, questions: 0 } as never;
    expect(headerTotalsOf([{ id: 'a', area: 'a', counts }, { id: 'b', area: 'b', counts }], { closed: 7 })).toMatchObject({ open: 2, closed: 7 });
  });

  it('takes the service\'s buckets, each defect in one, where it serves them', () => {
    const counts = { open: 9, unlanded: 9, closed: 9, questions: 9, fixing: 9 } as never;
    const buckets = { untriaged: 1, questions: 2, open: 3, ejected: 4, fixing: 5, unlanded: 6 };
    expect(headerTotalsOf([{ id: 'a', area: 'a', counts }], { closed: 7, buckets }, 99, { untriaged: 99, ejected: 99 })).toEqual({ scoured: 1, ...buckets, closed: 7 });
  });

  it('takes an older service\'s questions out of its tallies\' open, which holds them', () => {
    const counts = { open: 5, unlanded: 0, closed: 0, questions: 2 } as never;
    expect(headerTotalsOf([{ id: 'a', area: 'a', counts }])).toMatchObject({ open: 3, questions: 2 });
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

  it('links the open questions to the Questions page, given where it is', () => {
    expect(headerStatsOf({ ...base, questions: 2 }).find((s) => s.key === 'questions')?.href).toBeUndefined();
    expect(headerStatsOf({ ...base, questions: 2, questionsHref: '#weasel/questions' }).find((s) => s.key === 'questions')).toMatchObject({ value: '2', href: '#weasel/questions' });
  });

  it('counts defects left to triage, only when there are some', () => {
    expect(headerStatsOf(base).map((s) => s.key)).not.toContain('untriaged');
    expect(headerStatsOf({ ...base, untriaged: 7 }).find((s) => s.key === 'untriaged')).toMatchObject({ glyph: 'stethoscope', value: '7', label: 'defects untriaged' });
  });

  it('lists the defects in the order they move, then the areas, then the going rate', () => {
    expect(headerStatsOf({ ...base, questions: 1, untriaged: 1, spots: 1, ejected: 1, fixing: 1, unlanded: 1, going: '$0.60' }).map((s) => s.key))
      .toEqual(['untriaged', 'questions', 'open', 'ejected', 'fixing', 'closed', 'spots', 'scoured', 'going']);
  });

  it('puts the project\'s size beside its areas, where the service serves their lines', () => {
    expect(headerStatsOf(base).find((s) => s.key === 'scoured')).not.toHaveProperty('aside');
    expect(headerStatsOf({ ...base, lines: projectLinesOf({ a: 700_000, b: 72_331 }) }).find((s) => s.key === 'scoured'))
      .toMatchObject({ value: '3', aside: '772.3k', label: 'areas scoured, in a project of 772,331 lines' });
    expect(projectLinesOf({})).toBeNull();
  });
});
