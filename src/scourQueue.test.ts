import { describe, expect, it } from 'vitest';
import { candidateOf, scourQueueOf } from './scourQueue.mjs';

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

  it('takes areas by priority first, a priority 5 one after the rest even when begun', () => {
    const candidates = [
      { id: 'low', usd: 0.1, stopped: null, begun: true, tier: '5' },
      { id: 'fresh', usd: 0.5, stopped: null, begun: false, tier: '3' },
      { id: 'pinned', usd: 0.9, stopped: null, begun: true, tier: '1' },
    ];
    expect(scourQueueOf(candidates).map((c) => c.id)).toEqual(['pinned', 'fresh', 'low']);
  });

  it('orders priorities 2 and 4 ahead of price', () => {
    const candidates = [
      { id: 'four', usd: 0.1, stopped: null, begun: true, tier: '4' },
      { id: 'three', usd: 0.2, stopped: null, begun: true },
      { id: 'two', usd: 0.9, stopped: null, begun: true, tier: '2' },
    ];
    expect(scourQueueOf(candidates).map((c) => c.id)).toEqual(['two', 'three', 'four']);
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

describe('candidateOf', () => {
  it("judges a split's part by the passes it inherited, so one they settle never heads the queue", () => {
    // Its parent's three passes saw each of its two defects every time: nothing left unseen.
    const part = {
      area: 'part', lines: 1000, files: ['a.ts'], occasions: [],
      carried: { area: 'parent', commit: 'c', occasions: [{ n: 1 }, { n: 2 }, { n: 3 }] },
      defects: [1, 2].map((k) => ({ id: `D${k}`, sightings: [], carried: { area: 'parent', commit: 'c', id: `D${k}`, sightings: [1, 2, 3] } })),
    };
    const rule = { max: 40, factor: 1, stopNextNew: 0.1, stopUnseenPerKloc: 1, openingUsd: 1 };
    const c = candidateOf({}, '/nowhere', 'part', part, rule);
    expect(c.begun).toBe(true);
    expect(c.stopped).toMatch(/unseen|next review/);
  });
});
