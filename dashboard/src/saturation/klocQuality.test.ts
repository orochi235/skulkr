import { describe, expect, it } from 'vitest';
import { klocTintOf, klocToneOf } from './klocQuality';

describe("an area's size as a loot tier", () => {
  it('steps up a rarity each thousand lines, legendary from 4k on, none without a count', () => {
    expect([0, 999, 1000, 1999, 2000, 3500, 4000, 12000].map((n) => klocToneOf(n)!.name))
      .toEqual(['common', 'common', 'uncommon', 'uncommon', 'rare', 'epic', 'legendary', 'legendary']);
    expect(klocToneOf(500)!.color).toBe('#ffffff');
    expect(klocToneOf(null)).toBeNull();
    expect(klocTintOf(null)).toBeUndefined();
    expect(klocTintOf(1500)).toBeDefined();
  });
});
