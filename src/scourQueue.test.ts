import { describe, expect, it } from 'vitest';
import { scourQueueOf } from './scourQueue.mjs';

describe('scourQueueOf', () => {
  it('orders by next-defect price, ties as given, leaving out stopped and held areas', () => {
    const candidates = [
      { id: 'a', usd: 0.4, stopped: null },
      { id: 'b', usd: 0.2, stopped: null },
      { id: 'c', usd: 0.4, stopped: null },
      { id: 'd', usd: 0.1, stopped: 'ready to fix' },
      { id: 'e', usd: 0.3, stopped: null },
    ];
    expect(scourQueueOf(candidates, (id) => id === 'e').map((c) => c.id)).toEqual(['b', 'a', 'c']);
  });

  it('takes every cycled area after those on their first cycle, even a cheaper one', () => {
    const candidates = [
      { id: 'cycled', usd: 0.1, stopped: null, begun: true, cycled: true },
      { id: 'fresh', usd: 2, stopped: null, begun: false },
    ];
    expect(scourQueueOf(candidates).map((c) => c.id)).toEqual(['fresh', 'cycled']);
  });

  it('takes every low-tier area after the rest, even a begun one', () => {
    const candidates = [
      { id: 'low', usd: 0.1, stopped: null, begun: true, tier: 'low' },
      { id: 'fresh', usd: 0.5, stopped: null, begun: false, tier: 'normal' },
      { id: 'pinned', usd: 0.9, stopped: null, begun: true, tier: 'pin' },
    ];
    expect(scourQueueOf(candidates).map((c) => c.id)).toEqual(['pinned', 'fresh', 'low']);
  });

  it('takes incomplete delves ahead of areas never delved, cheapest first within each', () => {
    const candidates = [
      { id: 'fresh', usd: 0.1, stopped: null, begun: false },
      { id: 'dear', usd: 0.9, stopped: null, begun: true },
      { id: 'cheap', usd: 0.3, stopped: null, begun: true },
      { id: 'done', usd: 0.2, stopped: 'saturated', begun: true },
    ];
    expect(scourQueueOf(candidates).map((c) => c.id)).toEqual(['cheap', 'dear', 'fresh']);
  });

  it('breaks a price tie by known defects per thousand lines, densest first', () => {
    const candidates = [
      { id: 'a', usd: 0.4, stopped: null, known: 1 },
      { id: 'b', usd: 0.4, stopped: null, known: 6 },
      { id: 'c', usd: 0.4, stopped: null, known: 0 },
      { id: 'd', usd: 0.3, stopped: null, known: 0 },
    ];
    expect(scourQueueOf(candidates).map((c) => c.id)).toEqual(['d', 'b', 'a', 'c']);
  });
});
