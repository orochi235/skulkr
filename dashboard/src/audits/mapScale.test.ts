import { describe, expect, it } from 'vitest';
import { mapScaleOf } from './mapScale';

describe("the map's scale", () => {
  it('stands for a round count of units, its swatch holding that many at the cells’ own density', () => {
    // 100 lines in 100×100 px: 100 px² a line, so a 16 px swatch holds about 2.56, shown as 2.
    const scale = mapScaleOf([{ id: 'a', x: 0, y: 0, width: 100, height: 100 }], [{ id: 'a', files: 3, size: 100 }]);
    expect(scale?.count).toBe(2);
    expect(scale!.side ** 2).toBeCloseTo(200);
  });

  it('counts files where an area carries no size', () => {
    const scale = mapScaleOf([{ id: 'a', x: 0, y: 0, width: 10, height: 10 }], [{ id: 'a', files: 50 }]);
    expect(scale?.count).toBe(100);
  });

  it('is none with nothing laid out', () => {
    expect(mapScaleOf([{ id: 'a', x: 0, y: 0, width: 0, height: 0 }], [{ id: 'a', files: 5 }])).toBeNull();
  });
});
