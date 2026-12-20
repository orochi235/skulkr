import { describe, expect, it } from 'vitest';
import { nextPriceOf, openingPriceOf, passRowsOf, priorOf } from './scourPrice.mjs';

/** A ledger whose occasion i (from 1) cost `costs[i-1]` and saw the defects in `seen[i-1]`. */
const ledgerOf = (seen: string[][], costs = seen.map(() => 1), sources = seen.map(() => 'claude')) => {
  const occasions = seen.map((_, i) => ({ n: i + 1, source: sources[i], costUsd: costs[i] }));
  const ids = [...new Set(seen.flat())];
  const defects = ids.map((id) => {
    const sightings = seen.flatMap((s, i) => (s.includes(id) ? [i + 1] : []));
    return { id, claim: id, where: '', firstOccasion: sightings[0], sightings, sources: { claude: sightings } };
  });
  return { area: 'a', commit: 'c', files: [], occasions, defects };
};

/** The worked example of saturation.test.ts: its passes found 4, 5, 2, 0 and 2 new defects. */
const SEEN = [['A', 'B', 'C', 'D'], ['D', 'B', 'E', 'F', 'G', 'H', 'I'], ['J', 'A', 'K', 'H'], ['A', 'D'], ['H', 'L', 'A', 'C', 'M']];

describe('nextPriceOf', () => {
  it('divides the last three passes\' average cost by what they found, the prior counted as one pass more', () => {
    // Passes 3 to 5 found 2, 0 and 2 for $2: (4 + 0.5) / 4 a pass, at $2/3.
    const p = nextPriceOf(ledgerOf(SEEN, [1, 1, 1, 0.5, 0.5]), 0.5);
    expect(p.passUsd).toBeCloseTo(2 / 3, 10);
    expect(p.expectedNew).toBeCloseTo(1.125, 10);
    expect(p.usd).toBeCloseTo(2 / 3 / 1.125, 10);
  });

  it('forecasts from the passes it has under three, and has no price under two', () => {
    expect(nextPriceOf(ledgerOf(SEEN.slice(0, 2)), 1).expectedNew).toBeCloseTo((4 + 5 + 1) / 3, 10);
    expect(nextPriceOf(ledgerOf([['A']])).usd).toBeUndefined();
  });

  it('prices a run of empty passes high by the prior, and at Infinity only with none', () => {
    const empty = ledgerOf([['A', 'B'], ['A', 'B'], ['A', 'B'], ['A', 'B']]);
    expect(nextPriceOf(empty, 0.4).usd).toBeCloseTo(1 / 0.1, 10);
    expect(nextPriceOf(empty, 0).usd).toBe(Infinity);
  });

  it('counts a defect carried in from another area as no find of the pass that first sights it', () => {
    const l = ledgerOf(SEEN);
    const carried = { ...l, defects: l.defects.map((d) => (d.id === 'M' ? { ...d, carried: { area: 'b', commit: 'c', id: 'D1' } } : d)) };
    expect(nextPriceOf(carried, 0).expectedNew).toBeCloseTo(nextPriceOf(l, 0).expectedNew! - 1 / 4, 10);
  });

  it('prices per defect per thousand lines under kloc, and not at all without the lines', () => {
    const perDefect = nextPriceOf(ledgerOf(SEEN), 1).usd!;
    expect(nextPriceOf({ ...ledgerOf(SEEN), lines: 4000 }, 1, 'kloc').usd).toBeCloseTo(perDefect * 4, 10);
    expect(nextPriceOf({ ...ledgerOf(SEEN), lines: 500 }, 1, 'kloc').usd).toBeCloseTo(perDefect / 2, 10);
    expect(nextPriceOf(ledgerOf(SEEN), 1, 'kloc').usd).toBeUndefined();
    expect(nextPriceOf({ ...ledgerOf(SEEN), lines: 4000 }, 1, 'defect').usd).toBe(perDefect);
  });

  it('prices a pass by the given sources\' own passes, or by every pass where it has none of theirs', () => {
    const mixed = ledgerOf(SEEN, [1, 1, 0.25, 0.25, 0.25], ['claude', 'claude', 'codex', 'codex', 'codex']);
    expect(nextPriceOf(mixed, 1, 'defect', ['claude']).passUsd).toBeCloseTo(1, 10);
    expect(nextPriceOf(mixed, 1, 'defect', ['codex']).passUsd).toBeCloseTo(0.25, 10);
    expect(nextPriceOf(mixed, 1, 'defect', ['gemini']).passUsd).toBeCloseTo(0.25, 10);
    expect(nextPriceOf(mixed).passUsd).toBeCloseTo(0.25, 10);
    // Claude's two passes found 4 and 5; the last three, Codex's, 2, 0 and 2.
    expect(nextPriceOf(mixed, 1, 'defect', ['claude']).expectedNew).toBeCloseTo(10 / 3, 10);
    expect(nextPriceOf(mixed, 1).expectedNew).toBeCloseTo(5 / 4, 10);
  });

  it('prices a fresh split part from its parent\'s passes, their cost scaled to its size, until it has two of its own', () => {
    const parent = ledgerOf(SEEN, [1, 1, 1, 0.5, 0.5]);
    const part = (lines?: number) => ({
      area: 'a.p1', commit: 'c', files: [], occasions: [], lines,
      carried: { area: 'a', commit: 'c', occasions: parent.occasions, lines: 8000 },
      defects: parent.defects.map((d, i) => ({ id: `D${i + 1}`, claim: d.claim, where: '', sightings: [], sources: {}, carried: { area: 'a', commit: 'c', id: d.id, sightings: d.sightings } })),
    });
    expect(nextPriceOf(part()).usd).toBeCloseTo(nextPriceOf(parent).usd!, 10);
    expect(nextPriceOf(part(1000)).passUsd).toBeCloseTo((2 / 3) * (1 / 8) ** 0.32, 10);
  });
});

describe('priorOf', () => {
  it('is half the new defects a pass found over the first three passes of each ledger that has had them', () => {
    // The worked example's first three passes found 4, 5 and 2; a ledger with two passes is left out.
    expect(priorOf([ledgerOf(SEEN), ledgerOf(SEEN.slice(0, 2))])).toBeCloseTo(11 / 3 / 2, 10);
    expect(priorOf([ledgerOf(SEEN.slice(0, 2))])).toBe(0.5);
  });

  it('pools only the given sources\' first passes, where any ledger has had three', () => {
    const l = ledgerOf(SEEN, undefined, ['claude', 'claude', 'codex', 'codex', 'codex']);
    expect(priorOf([l], ['codex'])).toBeCloseTo(4 / 3 / 2, 10);
    expect(priorOf([l], ['claude'])).toBeCloseTo(11 / 3 / 2, 10);
  });
});

describe('openingPriceOf', () => {
  it('pools the first five passes of each ledger that has had them, and falls back without one', () => {
    // The worked example finds 13 defects in its first five passes; a ledger with four passes is left out.
    expect(openingPriceOf([ledgerOf(SEEN, [2, 2, 2, 2, 5]), ledgerOf(SEEN.slice(0, 4))], 0.4)).toBeCloseTo(13 / 13, 10);
    expect(openingPriceOf([ledgerOf(SEEN.slice(0, 4))], 0.4)).toBe(0.4);
  });

  it('pools only the given sources\' first passes, where any ledger has had five, else every source\'s', () => {
    const twice = [...SEEN, ...SEEN.map((s) => s.map((id) => `${id}2`))];
    const codexFirst = ledgerOf(twice, [...SEEN.map(() => 0.25), ...SEEN.map(() => 1)], [...SEEN.map(() => 'codex'), ...SEEN.map(() => 'claude')]);
    // Its first five passes found 13 defects; its five Claude passes after them, 13 more of their own.
    expect(openingPriceOf([codexFirst], 0.4, 'defect', ['codex'])).toBeCloseTo(1.25 / 13, 10);
    expect(openingPriceOf([codexFirst], 0.4, 'defect', ['claude'])).toBeCloseTo(5 / 13, 10);
    expect(openingPriceOf([codexFirst], 0.4)).toBeCloseTo(1.25 / 13, 10);
    expect(openingPriceOf([codexFirst], 0.4, 'defect', ['gemini'])).toBeCloseTo(1.25 / 13, 10);
  });

  it('pools spend over defects per thousand lines under kloc, from ledgers whose lines are known', () => {
    // 13 defects in 2,000 lines and 13 in 500: $10 over 6.5 + 26 defects per thousand lines.
    const big = { ...ledgerOf(SEEN), lines: 2000 };
    const small = { ...ledgerOf(SEEN), lines: 500 };
    expect(openingPriceOf([big, small, ledgerOf(SEEN)], 0.4, 'kloc')).toBeCloseTo(10 / 32.5, 10);
  });

  it('falls back under kloc to the opening dollars scaled to the median known area, else as given', () => {
    const shallow = (lines?: number) => ({ ...ledgerOf(SEEN.slice(0, 2)), lines });
    expect(openingPriceOf([shallow(1000), shallow(3000), shallow(8000)], 0.4, 'kloc')).toBeCloseTo(1.2, 10);
    expect(openingPriceOf([shallow(1000), shallow(3000)], 0.4, 'kloc')).toBeCloseTo(0.8, 10);
    expect(openingPriceOf([shallow()], 0.4, 'kloc')).toBe(0.4);
  });
});

describe('passRowsOf', () => {
  it('lists each pass with the estimates and price as they stood after it', () => {
    const l = ledgerOf(SEEN, [1, 1, 1, 0.5, 0.5]);
    const rows = passRowsOf(l);
    expect(rows.map((r) => [r.n, r.new, r.distinct, r.spentUsd])).toEqual([[1, 4, 4, 1], [2, 5, 9, 2], [3, 2, 11, 3], [4, 0, 11, 3.5], [5, 2, 13, 4]]);
    expect(rows[0]).toMatchObject({ unseen: null, nextNew: null, nextUsd: null });
    expect(rows[2]!.nextUsd).toBeCloseTo(nextPriceOf(ledgerOf(SEEN.slice(0, 3))).usd!, 10);
    expect(rows[4]!.nextUsd).toBeCloseTo(nextPriceOf(l).usd!, 10);
  });
});
