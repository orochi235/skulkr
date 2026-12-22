import { describe, expect, it } from 'vitest';
import { shelfToneOf } from './LedgerHero';

describe('shelfToneOf', () => {
  it('draws the bar open over a count whose shelf tile is hollow, and solid over the rest', () => {
    const classes = (status: Parameters<typeof shelfToneOf>[0]) => shelfToneOf(status).split(' ');
    const hollow = classes('stale').filter((c) => !classes('fixed').includes(c) && !classes('waiting').includes(c));
    expect(hollow.some((c) => /hollow/.test(c))).toBe(true);
    expect(classes('fixed').some((c) => /hollow/.test(c))).toBe(false);
  });
});
