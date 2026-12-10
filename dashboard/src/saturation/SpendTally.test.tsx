import { describe, expect, it } from 'vitest';
import { spendOf } from './SpendTally';
import type { ListedLedger } from './saturation.types';

describe('spendOf', () => {
  it('sums finding and fixing into the total, a ledger with no fix run adding nothing to fixing', () => {
    const ledgers = [{ costUsd: 10, cost: { detectUsd: 10, fixUsd: 2.5, perFound: null, perClosed: null } }, { costUsd: 4 }, { costUsd: 1 }] as unknown as ListedLedger[];
    expect(spendOf(ledgers)).toEqual({ finding: 15, fixing: 2.5, total: 17.5 });
  });
});
