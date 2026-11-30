import { describe, expect, it } from 'vitest';
import { mixOf, rampAt, shadeOf } from './heat';

describe('mixOf', () => {
  it('mixes two oklch colors the given way toward the second, and gives null for any other form', () => {
    expect(mixOf('oklch(0.2 0.1 40)', 'oklch(1 0 40)', 0.3)).toBe('oklch(0.4400 0.0700 40.00)');
    expect(mixOf('#000', 'oklch(1 0 40)', 0.3)).toBeNull();
  });

  it('is what the ramp mixes with, falling back to the nearer stop', () => {
    expect(rampAt(['oklch(0.2 0.1 40)', 'oklch(1 0 40)'], 0.3)).toBe('oklch(0.4400 0.0700 40.00)');
    expect(rampAt(['#000', '#fff'], 0.7)).toBe('#fff');
  });
});

describe('shadeOf', () => {
  it("shades toward black, or white when dark, keeping the color's hue", () => {
    expect(shadeOf('oklch(0.72 0.157 157)', 0.27)).toBe('oklch(0.5256 0.1146 157.00)');
    expect(shadeOf('oklch(0.3 0.1 290)', 0.5)).toBe('oklch(0.6500 0.0500 290.00)');
  });
});
