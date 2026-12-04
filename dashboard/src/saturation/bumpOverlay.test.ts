import { describe, expect, it } from 'vitest';
import { ASKED_BUMP_MS, settledBump, withAskedBump } from './bumpOverlay';
import type { FixQueueRow } from './saturation.types';

const row = (area: string, running = false) => ({ area, running }) as FixQueueRow;
const bumps = { delve: ['z'], fix: [] };

describe('an asked bump', () => {
  it('leads the delve queue after the live run\'s planned areas', () => {
    const shown = withAskedBump({ queue: 'delve', ids: ['d', 'c'], at: 0 }, ['a', 'b', 'c', 'd', 'e'], 1, [], bumps);
    expect(shown.queue).toEqual(['a', 'd', 'c', 'b', 'e']);
    expect(shown.bumps.delve).toEqual(['d', 'c', 'z']);
  });

  it('leads the fix queue\'s waiting rows, behind those running', () => {
    const shown = withAskedBump({ queue: 'fix', ids: ['c'], at: 0 }, [], 0, [row('a'), row('r', true), row('c')], bumps);
    expect(shown.fixQueue.map((r) => r.area)).toEqual(['r', 'c', 'a']);
  });

  it('leaves the listing alone with none asked', () => {
    const fixQueue = [row('a')];
    expect(withAskedBump(null, ['a'], 0, fixQueue, bumps).fixQueue).toBe(fixQueue);
  });

  it('settles once the listing\'s bumps lead with it, or once too old', () => {
    const asked = { queue: 'fix' as const, ids: ['a', 'b'], at: 1000 };
    expect(settledBump(asked, { delve: [], fix: ['a'] }, 1000)).toBe(false);
    expect(settledBump(asked, { delve: [], fix: ['a', 'b', 'c'] }, 1000)).toBe(true);
    expect(settledBump(asked, { delve: [], fix: [] }, 1000 + ASKED_BUMP_MS + 1)).toBe(true);
  });
});
