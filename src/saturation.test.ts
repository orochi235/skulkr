import { describe, expect, it } from 'vitest';
import { chao2, chapmanPairs, estimateOf, estimatesOf, movedAfterOf, perSource, stopReason, isSeenOut, withCurrentPasses, withInherited, yieldRows } from './saturation.mjs';

/** Incidence by occasion: occ1 {A,B,C,D}, occ2 {D,B,E,F,G,H,I}, occ3 {J,A,K,H}, occ4 {A,D}, occ5 {H,L,A,C,M}. */
const SEEN = [['A', 'B', 'C', 'D'], ['D', 'B', 'E', 'F', 'G', 'H', 'I'], ['J', 'A', 'K', 'H'], ['A', 'D'], ['H', 'L', 'A', 'C', 'M']];
const ledgerOf = (seen: string[][], sourceOf = (_n: number) => 'claude') => {
  const occasions = seen.map((_, i) => ({ n: i + 1, source: sourceOf(i + 1) }));
  const ids = [...new Set(seen.flat())];
  const defects = ids.map((id) => {
    const sightings = seen.flatMap((s, i) => (s.includes(id) ? [i + 1] : []));
    const sources: Record<string, number[]> = {};
    for (const n of sightings) (sources[sourceOf(n)] ??= []).push(n);
    return { id, claim: id, where: '', firstOccasion: sightings[0], sightings, sources };
  });
  return { area: 'a', commit: 'c', files: [], occasions, defects };
};

describe('chao2', () => {
  it('matches the worked example after five occasions', () => {
    const l = ledgerOf(SEEN);
    const s = chao2(l.occasions, l.defects);
    expect(s).toMatchObject({ m: 5, S: 13, Q1: 8, Q2: 2, U: 22 });
    expect(s.f0).toBeCloseTo(12.8, 10);
    expect(s.total).toBeCloseTo(25.8, 10);
    expect(s.nextNew).toBeCloseTo(0.3232, 3);
  });

  it('counts only the occasions it is given, and takes occasion numbers as well as records', () => {
    const l = ledgerOf(SEEN);
    const s = chao2([1, 2], l.defects);
    // A, C seen once; B, D twice; E–I once.
    expect(s).toMatchObject({ m: 2, S: 9, Q1: 7, Q2: 2, U: 11 });
    expect(s.f0).toBeCloseTo(0.5 * 49 / 4, 10);
  });

  it('uses the bias-corrected form when no defect was seen twice', () => {
    const l = ledgerOf([['A', 'B', 'C'], ['D']]);
    const s = chao2(l.occasions, l.defects);
    expect(s).toMatchObject({ Q1: 4, Q2: 0 });
    expect(s.f0).toBeCloseTo(0.5 * 4 * 3 / 2, 10);
    expect(s.coverage).toBeCloseTo(1 - (1 * 3) / (1 * 3 + 2), 10);
  });

  it('agrees with f0 that one defect seen once leaves nothing unseen', () => {
    const l = ledgerOf([[], ['A'], []]);
    expect(chao2(l.occasions, l.defects)).toMatchObject({ Q1: 1, Q2: 0, f0: 0, coverage: 1, nextNew: 0 });
  });

  it('leaves every estimate undefined for one occasion, and full coverage once nothing is a singleton', () => {
    const one = ledgerOf([['A']]);
    expect(chao2(one.occasions, one.defects)).toMatchObject({ m: 1, S: 1, f0: undefined, nextNew: undefined });
    const twice = ledgerOf([['A'], ['A']]);
    expect(chao2(twice.occasions, twice.defects)).toMatchObject({ f0: 0, coverage: 1, nextNew: 0 });
    const none = ledgerOf([[], []]);
    expect(chao2(none.occasions, none.defects)).toMatchObject({ S: 0, f0: 0, nextNew: 0 });
  });
});

describe('per source and across sources', () => {
  const bySource = (n: number) => (n % 2 ? 'claude' : 'codex');

  it("runs chao2 over each source's occasions alone", () => {
    const per = perSource(ledgerOf(SEEN, bySource));
    expect(Object.keys(per)).toEqual(['claude', 'codex']);
    expect(per.claude).toMatchObject({ m: 3 });
    expect(per.codex).toMatchObject({ m: 2, S: 8 });
  });

  it("takes Chapman over each source's union", () => {
    const [pair] = chapmanPairs(ledgerOf(SEEN, bySource));
    // claude: occ 1, 3, 5 → A B C D J K H L M (9); codex: occ 2, 4 → D B E F G H I A (8); both: A B D H.
    expect(pair).toMatchObject({ a: 'claude', b: 'codex', n1: 9, n2: 8, overlap: 4 });
    expect(pair.total).toBeCloseTo(10 * 9 / 5 - 1, 10);
    expect(chapmanPairs(ledgerOf(SEEN))).toEqual([]);
  });

  it('takes Chapman over the pooled Chao2 where two sources find different defects', () => {
    // claude (occasions 1, 3) finds A and B twice each, codex (2, 4) C and D: pooled, nothing is unseen.
    const apart = ledgerOf([['A', 'B'], ['C', 'D'], ['A', 'B'], ['C', 'D']], bySource);
    const stats = estimateOf(apart);
    expect(stats).toMatchObject({ by: 'chapman', f0: 4, nextNew: 0.5, pooled: { f0: 0 } });
    const alone = estimateOf(ledgerOf([['A', 'B'], ['C', 'D'], ['A', 'B'], ['C', 'D']]));
    expect(alone.by).toBeUndefined();
    expect(alone.f0).toBe(0);
  });

  it('pairs every two of three sources', () => {
    const three = (n: number) => ['x', 'y', 'z'][n % 3];
    expect(estimatesOf(ledgerOf(SEEN, three)).chapman.map((p) => `${p.a}-${p.b}`)).toEqual(['y-z', 'y-x', 'z-x']);
  });
});

describe('yieldRows', () => {
  it('gives each occasion its new defects and the running estimate', () => {
    const rows = yieldRows(ledgerOf(SEEN));
    expect(rows.map((r) => r.new)).toEqual([4, 5, 2, 0, 2]);
    expect(rows.map((r) => r.stats.S)).toEqual([4, 9, 11, 11, 13]);
    expect(rows[0].stats.f0).toBeUndefined();
    expect(rows[4].stats.f0).toBeCloseTo(12.8, 10);
  });

  it('gives each occasion the cost so far per distinct defect so far', () => {
    const l = ledgerOf([[], ['A', 'B'], ['B', 'C']]);
    l.occasions = l.occasions.map((o, i) => ({ ...o, costUsd: [1, 2, 3][i] }));
    const rows = yieldRows(l);
    expect(rows.map((r) => r.spentUsd)).toEqual([1, 3, 6]);
    expect(rows.map((r) => r.usdPerDefect)).toEqual([undefined, 1.5, 2]);
  });
});

describe('stopReason', () => {
  const rule = { max: 40, stopNextNew: 0.1, stopUnseenPerKloc: undefined, stopUsdPerDefect: undefined, usd: undefined };
  it('stops at the limit, under one unseen, or under the next-new floor, and not before', () => {
    expect(stopReason({ m: 40, f0: 9, nextNew: 0.5 }, rule)).toMatch(/limit of 40/);
    expect(stopReason({ m: 6, f0: 0.4, nextNew: 0.2 }, rule)).toMatch(/fewer than one/);
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.08 }, rule)).toMatch(/under 10%/);
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.12 }, rule)).toBeNull();
    expect(stopReason({ m: 1, f0: undefined, nextNew: undefined }, rule)).toBeNull();
  });

  it('stops once one defect has been found stopSeen times, before minPasses and whatever stopGates asks', () => {
    const seen = { ...rule, stopSeen: 5, minPasses: 10, stopGates: 3 };
    expect(stopReason({ m: 5, f0: 9, nextNew: 0.9, mostSeen: 5 }, seen)).toMatch(/found 5 times/);
    expect(isSeenOut({ mostSeen: 5 }, seen)).toBe(true);
    expect(stopReason({ m: 5, f0: 9, nextNew: 0.9, mostSeen: 4 }, seen)).toBeNull();
    expect(isSeenOut({ mostSeen: 9 }, { ...seen, stopSeen: 0 })).toBe(false);
  });

  it('goes on delving an area dense with known defects while its passes still find new ones', () => {
    // diagram-formats at its fifth pass (2026-11-26): 20 defects in 3,583 lines.
    expect(stopReason({ m: 5, S: 20, f0: 30, nextNew: 0.6 }, { ...rule, minPasses: 5, stopUsdPerDefect: 1.5 }, { lines: 3583, price: { usd: 0.5 } })).toBeNull();
  });

  it('lets no estimate stop a ledger before minPasses, though the limit of occasions and the spend cap still do', () => {
    const held = { ...rule, minPasses: 5, stopUnseenPerKloc: 1, stopUsdPerDefect: 1.5, usd: 1 };
    // forge.vite.part1's second pass (2026-11-26): 3.0 unseen over 3,200 lines read as saturated with next-new at 100%.
    expect(stopReason({ m: 2, f0: 3, nextNew: 1 }, held, { lines: 3200, price: { usd: 9, passUsd: 0.5 }, spentUsd: 0 })).toBeNull();
    expect(stopReason({ m: 5, f0: 3, nextNew: 1 }, held, { lines: 3200 })).toMatch(/per thousand lines/);
    expect(stopReason({ m: 2, f0: 3, nextNew: 1 }, held, { lines: 3200, price: { usd: 0.5, passUsd: 0.5 }, spentUsd: 0.8 })).toMatch(/past the \$1\.00 limit/);
    expect(stopReason({ m: 2, f0: 3, nextNew: 1 }, { ...held, max: 2 })).toMatch(/limit of 2/);
  });

  it('holds unseen defects to a density per thousand lines where the lines are known', () => {
    const dense = { ...rule, stopUnseenPerKloc: 1 };
    expect(stopReason({ m: 6, f0: 2, nextNew: 0.5 }, dense, { lines: 4000 })).toBe('fewer than 1 defect per thousand lines estimated unseen (0.50)');
    expect(stopReason({ m: 6, f0: 2, nextNew: 0.5 }, dense, { lines: 1000 })).toBeNull();
    expect(stopReason({ m: 6, f0: 0.4, nextNew: 0.5 }, dense, { lines: 200 })).toBeNull();
    expect(stopReason({ m: 6, f0: 0.4, nextNew: 0.5 }, dense)).toMatch(/fewer than one defect/);
  });

  it('goes on past tripped gates until stopGates of them trip at once', () => {
    const two = { ...rule, stopGates: 2, stopUsdPerDefect: 1.5 };
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.08 }, two, { price: { usd: 1 } })).toBeNull();
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.08 }, two, { price: { usd: 2 } })).toBe("the next occasion's chance of a new finding is under 10% (8.0%); the next defect would cost about $2.00, over the limit of $1.50");
    expect(stopReason({ m: 40, f0: 3, nextNew: 0.5 }, two)).toMatch(/limit of 40/);
  });

  it('stops when the next defect costs over the limit, or another pass would spend past the cap', () => {
    const priced = { ...rule, stopUsdPerDefect: 1.5, usd: 10 };
    const stats = { m: 6, f0: 3, nextNew: 0.3 };
    expect(stopReason(stats, priced, { price: { usd: 2.4, passUsd: 0.8 }, spentUsd: 1 })).toBe('the next defect would cost about $2.40, over the limit of $1.50');
    expect(stopReason(stats, priced, { price: { usd: 1.2, passUsd: 0.8 }, spentUsd: 9.5 })).toBe('another pass would take spending past the $10.00 limit ($9.50 spent)');
    expect(stopReason(stats, priced, { price: { usd: 1.2, passUsd: 0.8 }, spentUsd: 9 })).toBeNull();
    expect(stopReason(stats, priced, { price: { usd: undefined, passUsd: 0.8 }, spentUsd: 0 })).toBeNull();
  });

  it('stops once the found share reaches its threshold where that gate is on', () => {
    const found = { ...rule, stopFoundShare: 0.9, stopsOff: ['unseen', 'new', 'price', 'yield'] };
    expect(stopReason({ m: 6, S: 19, f0: 1, total: 20, nextNew: 0.5 }, found)).toBe('95.0% of the defects estimated are found, at least 90%');
    expect(stopReason({ m: 6, S: 17, f0: 3, total: 20, nextNew: 0.5 }, found)).toBeNull();
  });

  it('stops under the next yield where that gate is on, and skips any gate switched off', () => {
    const yielding = { ...rule, stopNextYield: 1, stopsOff: [] };
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.5 }, yielding, { price: { usd: 1, expectedNew: 0.6 } })).toBe('the next pass is expected to find fewer than 1 new defect (0.60)');
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.5 }, { ...yielding, stopsOff: ['yield'] }, { price: { usd: 1, expectedNew: 0.6 } })).toBeNull();
    expect(stopReason({ m: 6, f0: 0.4, nextNew: 0.08 }, { ...rule, stopsOff: ['unseen', 'new'] })).toBeNull();
  });

  it('asks no more gates to trip than are switched on', () => {
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.08 }, { ...rule, stopGates: 3, stopsOff: ['unseen', 'price', 'yield', 'found'] })).toMatch(/under 10%/);
  });

  it('names the unit of the price and limit under kloc', () => {
    const kloc = { ...rule, stopUsdPerDefect: 1.5, priceBy: 'kloc' };
    expect(stopReason({ m: 6, f0: 3, nextNew: 0.3 }, kloc, { price: { usd: 2.4 } })).toBe('the next defect would cost about $2.40 per defect/kloc, over the limit of $1.50 per defect/kloc');
  });
});

describe("a part's inherited passes", () => {
  const part = {
    occasions: [{ n: 1 }, { n: 2 }],
    carried: { area: 'src', commit: 'c', occasions: [{ n: 1 }, { n: 2 }, { n: 3 }] },
    defects: [
      { id: 'D1', sightings: [2], carried: { area: 'src', commit: 'c', id: 'D4', sightings: [1, 3] } },
      { id: 'D2', sightings: [], carried: { area: 'src', commit: 'c', id: 'D7', sightings: [2] } },
      { id: 'D3', sightings: [1] },
    ],
  };

  it("numbers the parent's passes ahead of the part's own, and sights its carried defects on them", () => {
    const all = withInherited(part);
    expect(all.occasions.map((o: { n: number; inherited?: boolean }) => [o.n, Boolean(o.inherited)])).toEqual([[-3, true], [-2, true], [-1, true], [1, false], [2, false]]);
    expect(all.defects.map((d: { sightings: number[] }) => d.sightings)).toEqual([[-3, -1, 2], [-2], [1]]);
  });

  it('estimates over every pass, and counts its inherited ones toward the pass limits', () => {
    const stats = estimateOf(part);
    expect([stats.m, stats.S, stats.Q1, stats.Q2, stats.own]).toEqual([5, 3, 2, 0, 5]);
    expect(stopReason(stats, { max: 6, minPasses: 6, stopNextNew: 1 })).toBeNull();
    expect(stopReason(stats, { max: 5, minPasses: 0, stopNextNew: 0 })).toMatch(/limit of 5/);
  });

  it("counts only the parent's passes since its own code last moved", () => {
    expect(estimateOf({ ...part, carried: { ...part.carried, after: 2 } }).own).toBe(3);
  });

  it("sights on the inherited passes only the defects carried from the donor they came from", () => {
    const mixed = { ...part, defects: [...part.defects, { id: 'D4', sightings: [], carried: { area: 'text.styles', commit: 'd', id: 'D1', sightings: [1, 2] } }] };
    expect(withInherited(mixed).defects.map((d: { sightings: number[] }) => d.sightings)).toEqual([[-3, -1, 2], [-2], [1], []]);
  });

  it('sights a defect carried twice on the passes of the donor it first came from', () => {
    const twice = { ...part, defects: [{ id: 'D1', sightings: [], carried: { area: 'mid', commit: 'm', id: 'D9', sightings: [], from: { area: 'src', commit: 'c', id: 'D4', sightings: [1, 3] } } }] };
    expect(withInherited(twice).defects.map((d: { sightings: number[] }) => d.sightings)).toEqual([[-3, -1]]);
  });

  it('leaves a ledger with nothing inherited as it is', () => {
    const plain = { occasions: [{ n: 1 }], defects: [] };
    expect(withInherited(plain)).toBe(plain);
  });
});

describe('passes on the current code', () => {
  // A, B and C each seen once before a spot fix moved the code after pass 2; D seen on both sides of it.
  const ledger = {
    ...ledgerOf([['A', 'B', 'D'], ['C', 'D'], ['D', 'E'], ['D', 'E', 'F'], ['G']]),
    spotFixes: [
      { id: 'X', verdict: 'fixed', after: 1, from: 'c', to: 'c' },
      { id: 'Y', verdict: 'fixed', after: 2, from: 'c', to: 'd' },
    ],
  };

  it('starts after the last spot fix that moved the code, and nowhere without one', () => {
    expect(movedAfterOf(ledger)).toBe(2);
    expect(movedAfterOf({ ...ledger, spotFixes: [{ id: 'X', after: 4, from: 'c', to: 'c' }] })).toBe(0);
    expect(withCurrentPasses(ledger).occasions.map((o: { n: number }) => o.n)).toEqual([3, 4, 5]);
  });

  it('estimates over every pass, the move discarding none', () => {
    const stats = estimateOf(ledger);
    expect([stats.m, stats.Q1, stats.own, stats.total]).toEqual([5, 5, 3, 5]);
    expect(stats.f0).toBe(chao2(ledger.occasions, ledger.defects).f0);
  });

  it('takes a spot fix that left the area\'s own files alone as no move', () => {
    expect(movedAfterOf({ ...ledger, spotFixes: [{ id: 'Y', after: 2, from: 'c', to: 'd', changed: false }] })).toBe(0);
    expect(movedAfterOf({ ...ledger, spotFixes: [{ id: 'Y', after: 2, from: 'c', to: 'd', changed: true }] })).toBe(2);
    // A landed fix run moves the ledger too, and the later move wins.
    expect(movedAfterOf({ ...ledger, spotFixes: [{ id: 'Y', after: 2, from: 'c', to: 'd', changed: true }], fixMoves: [{ run: 9, after: 4, from: 'd', to: 'e', changed: true }] })).toBe(4);
  });

  it('counts only those passes toward the pass limits, so a delve after the move runs its minimum again', () => {
    const stats = estimateOf(ledger);
    expect(stopReason({ ...stats, f0: 0 }, { max: 40, minPasses: 5, stopNextNew: 0, stopUnseenPerKloc: 1 }, { lines: 1000 })).toBeNull();
    expect(stopReason({ ...stats, f0: 0 }, { max: 40, minPasses: 3, stopNextNew: 0, stopUnseenPerKloc: 1 }, { lines: 1000 })).toMatch(/per thousand lines/);
    expect(stopReason(stats, { max: 3, minPasses: 0, stopNextNew: 0 })).toMatch(/limit of 3/);
  });

  it('drops a part\'s inherited passes too once its own code moves', () => {
    const part = {
      occasions: [{ n: 1 }, { n: 2 }, { n: 3 }],
      carried: { area: 'src', commit: 'c', occasions: [{ n: 1 }] },
      defects: [{ id: 'D1', sightings: [3], carried: { area: 'src', commit: 'c', id: 'D4', sightings: [1] } }],
      spotFixes: [{ id: 'D2', after: 1, from: 'c', to: 'd' }],
    };
    expect(withCurrentPasses(part).occasions.map((o: { n: number }) => o.n)).toEqual([2, 3]);
    expect(estimateOf(part).own).toBe(2);
  });
});
