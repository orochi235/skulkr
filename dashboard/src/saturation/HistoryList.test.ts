import { describe, expect, it } from 'vitest';
import { resultText, whenText } from './HistoryList';
import { fixResultOf, rowPickOf } from './historyRows';
import type { ScourHistoryRow } from './saturation.types';

describe('whenText and resultText', () => {
  it("gives today's runs a time and an earlier day's its date too", () => {
    const now = new Date(2026, 10, 28, 15, 0);
    expect(whenText(new Date(2026, 10, 28, 14, 11).toISOString(), now)).toBe('14:11');
    expect(whenText(new Date(2026, 10, 27, 9, 5).toISOString(), now)).toBe('11-27 09:05');
    expect(whenText(null, now)).toBe('–');
  });
  it("reads a delve's passes and new defects, and a fix run's tally of its defects", () => {
    expect(resultText({ kind: 'delve', from: 2, to: 20, found: 13 } as ScourHistoryRow)).toBe('19 passes · 13 new');
    expect(resultText({ kind: 'delve', from: 6, to: 6, found: 0 } as ScourHistoryRow)).toBe('1 pass · 0 new');
    expect(resultText({ kind: 'fix', defects: 13, tally: { closed: 5, closedBy: { landed: 3, dismissed: 2 }, landing: 0, fixed: 6, fixing: 0, question: 1, open: 1 }, result: '5 closed, 6 fixed, 1 question, 1 open of 13' } as ScourHistoryRow)).toBe('9/13 fixed');
    expect(resultText({ kind: 'spot', fixed: 4, defects: 4 } as ScourHistoryRow)).toBe('4/4 fixed');
    expect(resultText({ kind: 'split', parts: ['a_1', 'a_2', 'a_3'] } as unknown as ScourHistoryRow)).toBe('1 → 3');
  });
});

describe('a run over several areas', () => {
  const run = { kind: 'fix', run: 7, areas: ['a', 'b', 'c'], ledger: null, result: '3 closed of 3',
    byArea: { b: { tally: {}, result: '1 closed of 1' } } } as unknown as ScourHistoryRow;

  it('picks each of its areas in turn, the one after the area picked', () => {
    expect([rowPickOf(run, null), rowPickOf(run, 'a'), rowPickOf(run, 'b'), rowPickOf(run, 'c'), rowPickOf(run, 'x')]).toEqual(['a', 'b', 'c', 'a', 'a']);
    expect(rowPickOf({ ...run, areas: ['a'] }, 'a')).toBe('a');
  });

  it("reads an area's share of the run where the server gives one, else the whole", () => {
    expect([fixResultOf(run, 'b'), fixResultOf(run, 'a'), fixResultOf(run)]).toEqual(['1 closed of 1', '3 closed of 3', '3 closed of 3']);
  });
});
