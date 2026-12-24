import { describe, expect, it } from 'vitest';
import { holdsOf, isRecent, mergeReadings, readingOfStatusLine } from './quota.mjs';

const NOW = 1798074000_000;
const HOUR = 3_600_000;
const LIMITS = { fiveHour: 80, weekly: 80 };
const five = (used: number, resetsAt = NOW + 2 * HOUR) => ({ used, resetsAt });
const week = (used: number, resetsAt = NOW + 90 * HOUR) => ({ used, resetsAt });

describe('a reading', () => {
  it("reads the status line's file", () => {
    const r = readingOfStatusLine({ at: 1798073726, rate_limits: { five_hour: { used_percentage: 1, resets_at: 1798090200 }, seven_day: { used_percentage: 1, resets_at: 1798455600 } } });
    expect(r?.at).toBe(1798073726000);
    expect(r?.fiveHour?.used).toBe(1);
    expect(r?.weekly?.resetsAt).toBe(1798455600000);
    expect(r?.overage).toBeUndefined();
  });

  it('a missing window is unknown, not zero', () => {
    const r = readingOfStatusLine({ at: 1798073726, rate_limits: { seven_day: { used_percentage: 1, resets_at: 1798455600 } } });
    expect(r?.fiveHour).toBeUndefined();
    expect(r?.weekly?.used).toBe(1);
  });

  it.each([null, {}, { at: 'x' }, { at: 5 }, { at: 5, rate_limits: { five_hour: { used_percentage: '9' } } }])('a file saying nothing (%j) is no reading', (raw) => {
    expect(readingOfStatusLine(raw)).toBeNull();
  });

  it('the newer reading wins for each window', () => {
    const old = { at: NOW - 30_000, fiveHour: five(70), weekly: week(10), overage: true };
    const newer = { at: NOW, weekly: week(11) };
    for (const merged of [mergeReadings(old, newer, NOW), mergeReadings(newer, old, NOW)]) {
      expect(merged).toMatchObject({ at: NOW, fiveHour: { used: 70 }, weekly: { used: 11 }, overage: true });
      // The 5-hour figure keeps its own age, so one read between the two still replaces it.
      expect(mergeReadings(merged, { at: NOW - 10_000, fiveHour: five(72), weekly: week(1) }, NOW)).toMatchObject({ fiveHour: { used: 72 }, weekly: { used: 11 } });
    }
  });

  it('drops a window past its reset', () => {
    expect(mergeReadings({ at: NOW - HOUR, fiveHour: five(90, NOW), weekly: week(5) }, null, NOW)).toEqual({ at: NOW - HOUR, weekly: week(5) });
    expect(mergeReadings({ at: NOW - HOUR, fiveHour: five(90, NOW - 1) }, null, NOW)).toBeNull();
  });

  it('is recent for 15 minutes', () => {
    expect(isRecent({ at: NOW - 14 * 60_000 }, NOW)).toBe(true);
    expect(isRecent({ at: NOW - 15 * 60_000 }, NOW)).toBe(false);
    expect(isRecent(null, NOW)).toBe(false);
  });
});

describe('what holds an account', () => {
  it('holds at 80 and not at 79.9', () => {
    const holds = (reading: any) => holdsOf({ reading, limits: LIMITS, now: NOW });
    expect(holds({ at: NOW, fiveHour: five(79.9), weekly: week(79.9) })).toEqual([]);
    expect(holds({ at: NOW, fiveHour: five(80) })).toEqual([{ kind: 'fiveHour', until: NOW + 2 * HOUR }]);
    expect(holds({ at: NOW, weekly: week(80) })).toEqual([{ kind: 'weekly', until: null }]);
  });

  it('holds for every limit crossed', () => {
    const reading = { at: NOW, fiveHour: five(85), weekly: week(85) };
    expect(holdsOf({ reading, hold: { overage: NOW }, limits: LIMITS, now: NOW }).map((h) => h.kind)).toEqual(['fiveHour', 'weekly', 'overage']);
  });
});
