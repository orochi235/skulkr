import { describe, expect, it } from 'vitest';
import { asksByAreaOf, triageTitleOf } from './TriageList';

describe('asksByAreaOf', () => {
  it('groups asks by area, in the order each area was first asked, each why on a line', () => {
    expect(asksByAreaOf([
      { area: 'a', ids: ['D1'], why: 'changes the API', date: '1' },
      { area: 'b', ids: ['D2', 'D3'], why: 'file it', date: '2' },
      { area: 'a', ids: ['D4'], why: 'pick one', unsettled: 'a tolerance nobody stated', date: '3' },
    ])).toEqual([
      { area: 'a', ids: ['D1', 'D4'], whys: ['D1: changes the API', 'D4: pick one (no rule settles it: a tolerance nobody stated)'] },
      { area: 'b', ids: ['D2', 'D3'], whys: ['D2 D3: file it'] },
    ]);
  });
});

describe('triageTitleOf', () => {
  it('says a triage job is on it, and since when', () => {
    expect(triageTitleOf({ area: 'a', awaiting: 1, unread: 2, held: 'triage', since: '2026-12-20T10:00:00Z' })).toBe('a: 1 awaiting a ruling, 2 unread for a shared cause; triaging now, since 2026-12-20T10:00:00Z');
    expect(triageTitleOf({ area: 'a', awaiting: 1, unread: 2, held: 'fix' })).toMatch(/held by a fix until it ends$/);
  });
});
