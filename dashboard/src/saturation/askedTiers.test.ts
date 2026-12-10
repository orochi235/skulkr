import { describe, expect, it } from 'vitest';
import { levelAfter } from './askedTiers';

describe('levelAfter', () => {
  it('ignores an area keeping its priority, and takes that back keeping it too', () => {
    expect(levelAfter('2', 'off')).toBe('off 2');
    expect(levelAfter(undefined, 'off')).toBe('off');
    expect(levelAfter('off 2', 'on')).toBe('2');
    expect(levelAfter('off', 'on')).toBeUndefined();
  });

  it('sets a priority keeping the area ignored or not', () => {
    expect(levelAfter('off', '4')).toBe('off 4');
    expect(levelAfter('off 4', '3')).toBe('off');
    expect(levelAfter(undefined, '1')).toBe('1');
    expect(levelAfter('1', '3')).toBeUndefined();
  });
});
