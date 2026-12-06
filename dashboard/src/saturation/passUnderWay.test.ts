import { describe, expect, it } from 'vitest';
import { delvingText } from './DelveList';
import { passStatOf } from './LedgerHero';
import type { ListedLedger, SaturationLedger } from './saturation.types';

describe('the pass under way', () => {
  it('counts from the code’s last change, as the stop rule does, and every pass from an older service', () => {
    const moved = { occasions: 9, own: 0, running: { max: 40 }, stops: null } as unknown as SaturationLedger & ListedLedger;
    expect(passStatOf(moved, 40).slice(0, 2)).toEqual(['pass', '1']);
    expect(passStatOf(moved, 40)[3]).toContain('9 passes in all');
    expect(delvingText(moved)).toBe('pass 1/40');
    const older = { occasions: 9, running: { max: 40 }, stops: null } as unknown as SaturationLedger & ListedLedger;
    expect(passStatOf(older, 40).slice(0, 2)).toEqual(['pass', '10']);
    expect(passStatOf(older, 40)[3]).not.toContain('in all');
  });
});
