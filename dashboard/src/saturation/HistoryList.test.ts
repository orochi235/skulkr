import { describe, expect, it } from 'vitest';
import { historyTitleOf, resultText, whenText } from './HistoryList';
import { areaSetOf } from './groupPick';
import { fixResultOf, fixShortOf, rowPickOf } from './historyRows';
import { tallyMarksOf } from './TallyMarks';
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
    expect(resultText({ kind: 'fix', defects: 13, tally: { closed: 5, closedBy: { landed: 3, dismissed: 2 }, landing: 0, fixed: 6, fixing: 0, question: 1, open: 1 }, result: '5 closed, 6 fixed, 1 question, 1 open of 13' } as unknown as ScourHistoryRow)).toBe('9/13 fixed');
    expect(resultText({ kind: 'spot', fixed: 4, defects: 4 } as ScourHistoryRow)).toBe('4/4 fixed');
    expect(resultText({ kind: 'split', parts: ['a_1', 'a_2', 'a_3'] } as unknown as ScourHistoryRow)).toBe('1 → 3');
    expect(resultText({ kind: 'triage', rulings: 5, fix: 2, dismiss: 1, fixed: 1, filed: 1, read: 5, ask: 3, left: 0, symptoms: 2, causes: 1, answered: 4, forwarded: 1, raised: 2 } as unknown as ScourHistoryRow))
      .toBe('7 to fix (2 symptoms of 1 cause) · 4 answered · 1 forwarded · 2 raised · 1 dismissed · 1 already fixed · 1 filed');
    expect(resultText({ kind: 'triage', rulings: 0, failed: 'no JSON' } as unknown as ScourHistoryRow)).toBe('failed');
    expect(historyTitleOf({ kind: 'triage', area: 'a', rulings: 3, fix: 2, dismiss: 1, fixed: 0, read: 5, ask: 1, started: null, ended: null, usd: 0.42 } as unknown as ScourHistoryRow)).toMatch(/^triage of a: 7 to fix · 1 asked · 1 dismissed\n.*\$0\.42/);
  });
});

describe("a fix run's tally marks", () => {
  it('marks each non-zero state once, closed first and open last, questions apart from open', () => {
    const marks = tallyMarksOf({ open: 1, fixing: 0, fixed: 4, landing: 2, closed: 5, question: 1, closedBy: { landed: 5 } });
    expect(marks.map((m) => [m.key, m.n, m.tone])).toEqual([['closed', 5, 'fixed'], ['unlanded', 6, 'unlanded'], ['questions', 1, 'asked'], ['open', 1, 'found']]);
  });
});

describe('a run over several areas', () => {
  const run = { kind: 'fix', run: 7, areas: ['a', 'b', 'c'], ledger: null, result: '3 closed of 3',
    byArea: { b: { tally: {}, result: '1 closed of 1' } } } as unknown as ScourHistoryRow;

  it('picks its areas together, and a run of one area that area', () => {
    expect(areaSetOf(rowPickOf(run))).toEqual({ label: 'fix run 7', members: ['a', 'b', 'c'] });
    expect(areaSetOf(rowPickOf({ kind: 'spot', round: 4, areas: ['a', 'b'] } as unknown as ScourHistoryRow))).toEqual({ label: 'spot fix round 4', members: ['a', 'b'] });
    expect(rowPickOf({ ...run, areas: ['a'] })).toBe('a');
  });

  it("reads an area's share of the run where the server gives one, else the whole", () => {
    expect([fixResultOf(run, 'b'), fixResultOf(run, 'a'), fixResultOf(run)]).toEqual(['1 closed of 1', '3 closed of 3', '3 closed of 3']);
  });

  it('shortens an outcome to closed/total, of every state, an area\'s share where given', () => {
    const tally = (closed: number, landing: number) => ({ open: 1, fixing: 0, fixed: 0, landing, closed, question: 0, later: 1, closedBy: {} });
    const r = { ...run, tally: tally(4, 2), byArea: { b: { tally: tally(1, 0), result: '' } } } as unknown as ScourHistoryRow;
    expect([fixShortOf(r), fixShortOf(r, 'b'), fixShortOf(r, 'c')]).toEqual(['4/8', '1/3', '4/8']);
    expect(fixShortOf({ kind: 'spot', fixed: 2, defects: 3 } as unknown as ScourHistoryRow)).toBe('2/3');
  });
});
