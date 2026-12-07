import { describe, expect, it } from 'vitest';
import { cornerLayoutIn } from './cornerMarks';

const marks = { queue: 7, fix: 'queued', flags: ['bumped'], pinned: true } as const;

describe('cornerLayoutIn', () => {
  it('sets the marks in one row where the cell is wide enough', () => {
    const { marks: at } = cornerLayoutIn(marks, { x: 0, y: 0, width: 200, height: 40 });
    expect(new Set(at.map((m) => m.top)).size).toBe(1);
    expect(at.map((m) => m.x)).toEqual([...at.map((m) => m.x)].sort((a, b) => b - a));
  });

  it('stacks them one per row in a tall, thin cell', () => {
    const { size, marks: at } = cornerLayoutIn(marks, { x: 0, y: 0, width: 18, height: 200 });
    expect(at.map((m) => m.kind)).toEqual(['number', 'fix', 'flag', 'pin']);
    at.slice(1).forEach((m, i) => expect(at[i]!.top - m.top).toBe(size + 1));
    for (const m of at) expect(m.x + m.width).toBeLessThanOrEqual(18);
  });

  it('keeps the row in a cell too short to stack them', () => {
    const { marks: at } = cornerLayoutIn(marks, { x: 0, y: 0, width: 18, height: 20 });
    expect(new Set(at.map((m) => m.top)).size).toBe(1);
  });
});
