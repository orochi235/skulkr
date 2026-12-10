import { describe, expect, it } from 'vitest';
import { resultText, whenText } from './HistoryList';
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
    const tally = { open: 0, fixing: 0, fixed: 8, landing: 0, closed: 5, question: 0, closedBy: { 'ruled fixed': 4, dismissed: 1 } };
    expect(resultText({ kind: 'fix', defects: 13, tally } as ScourHistoryRow)).toBe('5 closed, 8 fixed of 13');
    expect(resultText({ kind: 'spot', fixed: 4, defects: 4 } as ScourHistoryRow)).toBe('4/4 fixed');
    expect(resultText({ kind: 'split', parts: ['a_1', 'a_2', 'a_3'] } as unknown as ScourHistoryRow)).toBe('1 → 3');
  });
});
