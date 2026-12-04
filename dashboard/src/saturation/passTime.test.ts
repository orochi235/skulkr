import { describe, expect, it } from 'vitest';
import { firstPassSinceOf, medianPassMinutesOf, passMinutesOf } from './passTime';

const at = (min: number | null) => ({ at: min === null ? null : new Date(Date.UTC(2026, 11, 3, 12, min)).toISOString() });
const since = at(0).at!;

describe('pass time', () => {
  it('counts each pass from the one before, the first from the delve start, leaving out passes before it', () => {
    expect(passMinutesOf([at(-30), at(10), at(14), at(null), at(30)], since)).toEqual([10, 4, 16]);
  });

  it('takes the median, null before any pass lands', () => {
    expect(medianPassMinutesOf([at(10), at(14), at(30)], since)).toBe(10);
    expect(medianPassMinutesOf([at(10), at(14)], since)).toBe(7);
    expect(medianPassMinutesOf([at(-5)], since)).toBeNull();
  });

  it("finds a delve's first pass, the next one while none has landed", () => {
    const passes = [{ n: 1, ...at(-30) }, { n: 2, ...at(-10) }, { n: 3, ...at(5) }, { n: 4, ...at(9) }];
    expect(firstPassSinceOf(passes, since, 4)).toBe(3);
    expect(firstPassSinceOf(passes.slice(0, 2), since, 2)).toBe(3);
  });
});
