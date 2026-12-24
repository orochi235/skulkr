import { describe, expect, it } from 'vitest';
import { defectBucketsOf, defectTotalsOf, withFixedEver } from './scourTotals.mjs';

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

describe('defectBucketsOf', () => {
  it('puts each defect not closed in one bucket, over areas\' own ledgers', () => {
    const own = ledger('a', 'a', [['q', 'question'], ['o', 'open'], ['u', 'open'], ['e', 'open'], ['eu', 'open'], ['f', 'fixing'], ['m', 'fixed'], ['l', 'landing'], ['c', 'closed']]);
    const aside = ledger('a.1', 'a', [['x', 'open'], ['y', 'question']]);
    const unread = new Set(['a D3', 'a D5']);
    const ejected = new Set(['a D4', 'a D5']);
    expect(defectBucketsOf([own, aside], { unread, ejected })).toEqual({ untriaged: 1, questions: 1, open: 1, ejected: 2, fixing: 1, unlanded: 2 });
  });
});

describe('defectBucketsOf over causes', () => {
  it("counts one cause's open symptoms once, wherever its others stand", () => {
    const own = { ...ledger('a', 'a', [['s', 'open'], ['s2', 'open'], ['s3', 'open'], ['f', 'fixing'], ['o', 'open']]), fix: { causes: [{ id: 'F1', ids: ['D1', 'D2', 'D3', 'D4'] }] } };
    expect(defectBucketsOf([own])).toMatchObject({ open: 2, fixing: 1 });
    expect(defectBucketsOf([own], { ejected: new Set(['a D3']) })).toMatchObject({ open: 2, ejected: 1 });
  });
});

describe('defectBucketsOf asked', () => {
  it('counts an open defect triage asked about as a question, as the Questions page does', () => {
    const own = ledger('a', 'a', [['o', 'open'], ['t', 'open']]);
    expect(defectBucketsOf([own], { asked: new Set(['a D2']) })).toMatchObject({ questions: 1, open: 1 });
  });
});
