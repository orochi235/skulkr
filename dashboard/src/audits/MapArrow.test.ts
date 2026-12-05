import { describe, expect, it } from 'vitest';
import { arrowBetween } from './MapArrow';

const pointsOf = (s: string) => s.split(' ').map((p) => p.split(',').map(Number) as [number, number]);

describe('arrowBetween', () => {
  it('runs from the source box edge to the target box edge, tip first', () => {
    const pts = pointsOf(arrowBetween({ x: 0, y: 0, width: 20, height: 20 }, { x: 200, y: 0, width: 20, height: 20 })!);
    expect(pts[0]).toEqual([196, 10]);
    expect(Math.min(...pts.map(([x]) => x))).toBeCloseTo(24);
  });

  it('draws nothing between boxes too close for its head', () => {
    expect(arrowBetween({ x: 0, y: 0, width: 20, height: 20 }, { x: 30, y: 0, width: 20, height: 20 })).toBeNull();
    expect(arrowBetween({ x: 0, y: 0, width: 20, height: 20 }, { x: 0, y: 0, width: 20, height: 20 })).toBeNull();
  });
});
