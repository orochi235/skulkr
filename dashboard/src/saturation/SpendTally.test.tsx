import { describe, expect, it } from 'vitest';
import { spendOf } from './SpendTally';
import type { SaturationLedger } from './saturation.types';

describe('spendOf', () => {
  it('sums finding and fixing into the total, a ledger with no fix run adding nothing to fixing', () => {
    const ledgers = [{ costUsd: 10, fixSpend: { usd: 2.5, fixed: 3 } }, { costUsd: 4 }, { costUsd: 1, fixSpend: null }] as unknown as SaturationLedger[];
    expect(spendOf(ledgers)).toEqual({ finding: 15, fixing: 2.5, total: 17.5 });
  });
});
