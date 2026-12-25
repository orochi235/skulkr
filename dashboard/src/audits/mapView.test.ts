import { describe, expect, it } from 'vitest';
import { HOME_VIEW } from '@weasel-js/core';
import { boxInView, fittedZoomOf, isHome } from './mapView';
import { mapScaleOf } from './mapLayout';

const size = { width: 400, height: 200 };
const view = { x: 100, y: 50, scale: { x: 2, y: 2 } };

describe("the map's zoom", () => {
  it('knows the whole map from any other view', () => {
    expect(isHome(HOME_VIEW)).toBe(true);
    expect(isHome({ ...HOME_VIEW, x: 1 })).toBe(false);
    expect(isHome(view)).toBe(false);
  });

  it('places a box as drawn, cut to what shows, or on the edge nearest it when out of sight', () => {
    const box = { x: 120, y: 60, width: 30, height: 10 };
    expect(boxInView(box, HOME_VIEW, size)).toEqual(box);
    expect(boxInView(box, view, size)).toEqual({ x: 40, y: 20, width: 60, height: 20 });
    expect(boxInView({ x: 90, y: 60, width: 20, height: 10 }, view, size)).toEqual({ x: 0, y: 20, width: 20, height: 20 });
    expect(boxInView({ x: 0, y: 60, width: 20, height: 10 }, view, size)).toEqual({ x: 0, y: 20, width: 0, height: 20 });
  });

  it('fits names at the zoom, a quarter octave at a time, never past it', () => {
    const at = (x: number) => fittedZoomOf({ x: 0, y: 0, scale: { x, y: x } });
    expect([at(1), at(1.1), at(2), at(4)]).toEqual([1, 1, 2, 4]);
    for (const x of [1.3, 3.14, 7, 12]) {
      expect(at(x)).toBeLessThanOrEqual(x);
      expect(x / at(x)).toBeLessThan(1.2);
    }
  });

  it('counts fewer files to a cell of a size the closer it is drawn', () => {
    const cells = [{ id: 'a', x: 0, y: 0, width: 400, height: 200 }];
    const areas = [{ id: 'a', files: 800 }];
    const [far, near] = [mapScaleOf(cells, areas)!, mapScaleOf(cells, areas, 4)!];
    expect(near.count).toBeLessThan(far.count);
    expect(near.side ** 2 / near.count).toBeCloseTo(16 * (far.side ** 2 / far.count));
  });
});
