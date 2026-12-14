import { describe, expect, it } from 'vitest';
import { ICON, iconBoxIn, mapScaleOf } from './mapLayout';

describe("an area's icon box", () => {
  it('is centered in its cell', () => {
    expect(iconBoxIn({ x: 10, y: 20, width: 100, height: 50 })).toEqual({ x: 48, y: 33, width: ICON.size, height: ICON.size });
  });

  it('is the same size in every cell that holds it, however large', () => {
    const sizes = [{ width: 40, height: 40 }, { width: 300, height: 90 }, { width: 33, height: 500 }]
      .map((c) => iconBoxIn({ x: 0, y: 0, ...c })?.width);
    expect(sizes).toEqual([ICON.size, ICON.size, ICON.size]);
  });

  it('is none in a cell without its margin to spare on both axes', () => {
    const least = ICON.size + 2 * ICON.margin;
    expect(iconBoxIn({ x: 0, y: 0, width: least, height: least })).not.toBeNull();
    expect(iconBoxIn({ x: 0, y: 0, width: least - 1, height: 400 })).toBeNull();
    expect(iconBoxIn({ x: 0, y: 0, width: 400, height: least - 1 })).toBeNull();
  });
});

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
