import { describe, expect, it } from 'vitest';
import { goingTextOf } from './LedgerHero';

const at = (goingUsd: number | null) => ({ limit: { usd: 2, times: 4, goingUsd, text: '' }, priceBy: 'defect' as const });

describe('goingTextOf', () => {
  it('gives the going rate per defect, a range where ledgers differ, and null with none', () => {
    expect(goingTextOf([at(0.54), at(0.54)])).toBe('$0.54 per defect');
    expect(goingTextOf([at(0.5), at(0.6)])).toBe('$0.50–$0.60 per defect');
    expect(goingTextOf([at(null)])).toBeNull();
  });
});
