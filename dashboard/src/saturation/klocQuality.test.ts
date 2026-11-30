import { describe, expect, it } from 'vitest';
import { klocColorOf, klocToneOf } from './klocQuality';

describe("an area's size as a loot tier", () => {
  it('steps up a rarity each thousand lines, legendary from 4k on, none without a count', () => {
    expect([0, 999, 1000, 1999, 2000, 3500, 4000, 12000].map((n) => klocToneOf(n)!.name))
      .toEqual(['common', 'common', 'uncommon', 'uncommon', 'rare', 'epic', 'legendary', 'legendary']);
    expect(klocToneOf(null)).toBeNull();
  });

  it('colors a kloc figure by its tier, leaving common and no count in the text\'s own color', () => {
    expect(klocColorOf(500)).toBeNull();
    expect(klocColorOf(null)).toBeNull();
    expect(klocColorOf(1500)).toBe(klocToneOf(1500)!.color);
  });
});
