import { describe, expect, it } from 'vitest';
import { EMPTY_TRAIL, steppedIn, withPick } from './pickHistory';

describe('pick history', () => {
  it('steps back and forward, a new pick dropping the picks ahead, a clear or a repeat adding none', () => {
    let t = ['a', 'b', null, 'b', 'c'].reduce(withPick, EMPTY_TRAIL);
    expect(t).toEqual({ ids: ['a', 'b', 'c'], at: 2 });
    expect(steppedIn(t, 1)).toBeNull();
    t = steppedIn(steppedIn(t, -1)!, -1)!;
    expect(t.ids[t.at]).toBe('a');
    expect(steppedIn(t, -1)).toBeNull();
    // Stepping back shows `a`, which the page reports as picked: that adds nothing.
    expect(withPick(t, 'a')).toBe(t);
    expect(withPick(t, 'd')).toEqual({ ids: ['a', 'd'], at: 1 });
  });
});
