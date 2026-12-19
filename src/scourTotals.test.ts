import { describe, expect, it } from 'vitest';
import { defectTotalsOf, withFixedEver } from './scourTotals.mjs';

const ledger = (id: string, area: string, defects: [claim: string, state: string, reason?: string][]) => ({
  id, area,
  defects: defects.map(([claim], i) => ({ id: `D${i + 1}`, claim })),
  states: Object.fromEntries(defects.map(([, state, reason], i) => [`D${i + 1}`, { state, reason }])),
});

describe('defectTotalsOf', () => {
  it('counts a defect carried into another area once', () => {
    expect(defectTotalsOf([
      ledger('a', 'a', [['leaks', 'closed'], ['throws', 'open']]),
      ledger('b', 'b', [['leaks', 'closed'], ['hangs', 'closed']]),
    ])).toEqual({ closed: 2 });
  });

  it('counts a defect only a set-aside ledger holds, and takes an area\'s own word for one both hold', () => {
    expect(defectTotalsOf([
      ledger('a', 'a', [['leaks', 'open']]),
      ledger('a.44b8f7d83e', 'a.old', [['leaks', 'closed'], ['drifts', 'closed'], ['stalls', 'open']]),
    ])).toEqual({ closed: 1 });
  });

  it('keeps a defect open while any area\'s own copy is', () => {
    expect(defectTotalsOf([ledger('a', 'a', [['leaks', 'closed']]), ledger('b', 'b', [['leaks', 'question']])])).toEqual({ closed: 0 });
  });

  it('counts nothing with no ledgers', () => {
    expect(defectTotalsOf([])).toEqual({ closed: 0 });
  });
});

describe('withFixedEver', () => {
  it("counts the defects fixed in an area's own ledger and those set aside from it, each once, on its own ledger alone", () => {
    const listed = withFixedEver([
      ledger('a', 'a', [['leaks', 'open'], ['throws', 'closed', 'landed'], ['hangs', 'closed', 'dismissed'], ['skips', 'fixed']]),
      ledger('a.44b8f7d83e', 'a', [['leaks', 'closed', 'landed'], ['throws', 'closed', 'landed'], ['drifts', 'closed', 'ruled fixed'], ['stalls', 'closed', 'duplicate']]),
      ledger('b', 'b', []),
    ]);
    // Its own ledger holds `leaks` open, whatever the one set aside says.
    expect(listed.map((l: { fixedEver?: number }) => l.fixedEver)).toEqual([2, undefined, 0]);
  });
});
