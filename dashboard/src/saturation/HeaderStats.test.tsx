import { describe, expect, it } from 'vitest';
import { headerStatsOf } from './HeaderStats';

describe('headerStatsOf', () => {
  const base = { scoured: 3, open: 9, fixed: 4, questions: 0, spots: 0, going: null };

  it('counts ejected fixes with their own mark, only when there are some', () => {
    expect(headerStatsOf(base).map((s) => s.key)).not.toContain('ejected');
    const stat = headerStatsOf({ ...base, ejected: 2 }).find((s) => s.key === 'ejected');
    expect(stat).toMatchObject({ glyph: 'eject', value: '2', label: 'fixes ejected', tone: 'ejected' });
  });
});
