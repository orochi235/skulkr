import { describe, expect, it } from 'vitest';
import { spendOf } from './SpendTally';
import type { ListedLedger } from './saturation.types';

describe('spendOf', () => {
  it('sums finding and fixing into the total, a ledger with no fix run adding nothing to fixing', () => {
    const ledgers = [{ costUsd: 10, cost: { fixUsd: 2.5, perFound: null, perClosed: null } }, { costUsd: 4 }, { costUsd: 1 }] as unknown as ListedLedger[];
    expect(spendOf(ledgers)).toEqual({ finding: 15, fixing: 2.5, triage: 0, total: 17.5 });
  });

  it("adds triage's spend, which no ledger carries, to the total", () => {
    const ledgers = [{ costUsd: 10, cost: { fixUsd: 2, perFound: null, perClosed: null } }] as unknown as ListedLedger[];
    expect(spendOf(ledgers, 0.75)).toEqual({ finding: 10, fixing: 2, triage: 0.75, total: 12.75 });
  });
});
