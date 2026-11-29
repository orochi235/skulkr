import { describe, expect, it } from 'vitest';
import { armOf } from './scourAreas.mjs';
import { armOfLedger, armsReadOf, powerFitOf } from './scourArms.mjs';

const ARMS = [1000, 1600, 2600, null];
const occ = (n: number, findings: number, costUsd: number, source = 'claude') => ({ n, source, findings, costUsd });

describe('the subarea experiment read', () => {
  it("takes a fresh ledger's recorded target, an old whole area's arm from its id, and no arm for an old area cut since", () => {
    expect(armOfLedger({ area: 'a_1', target: 1600 }, ARMS, new Set())).toBe(1600);
    expect(armOfLedger({ area: 'core.text' }, ARMS, new Set())).toBe(armOf('core.text', ARMS));
    expect(armOfLedger({ area: 'core.canvas' }, ARMS, new Set(['core.canvas']))).toBeUndefined();
  });

  it('fits a power law exactly where the points lie on one', () => {
    const fit = powerFitOf([[100, 2 * 100 ** 0.5], [400, 2 * 400 ** 0.5], [900, 2 * 900 ** 0.5]])!;
    expect(fit.a).toBeCloseTo(2, 6);
    expect(fit.b).toBeCloseTo(0.5, 6);
  });

  it("sums each arm's areas and predicts its findings per dollar from every ledger's early passes", () => {
    const ledgers = [
      { area: 'x_1', target: 1000, lines: 1000, occasions: [occ(1, 3, 1), occ(2, 2, 1)], defects: [{ firstOccasion: 1 }, { firstOccasion: 2 }] },
      { area: 'y', target: null, lines: 4000, occasions: [occ(1, 3, 2), occ(2, 1, 2, 'codex')], defects: [{ firstOccasion: 1 }] },
    ];
    const { arms, prior } = armsReadOf(ledgers, ARMS, new Set());
    const small = arms.find((r) => r.arm === '1000')!, whole = arms.find((r) => r.arm === 'whole')!;
    expect([small.areas, small.passes, small.distinct, small.usd]).toEqual([1, 2, 2, 2]);
    expect(whole.prior.lines).toBe(4000);
    expect(prior.passes).toBe(3);
    expect(small.prior.findingsPerUsd!).toBeGreaterThan(whole.prior.findingsPerUsd!);
  });
});
